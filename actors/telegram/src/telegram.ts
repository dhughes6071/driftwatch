/**
 * Telegram's public channel web preview (t.me/s/<channel>), mapped Nov 2026
 * (test/fixtures). 20 posts per page; older pages with ?before=<lowest id>;
 * search inside a channel with ?q=<words>. No login.
 */

export function channelName(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{4,32})(?:[/?#].*)?$/) ?? s.match(/^@?([A-Za-z0-9_]{4,32})$/);
  if (!m) return null;
  const n = m[1];
  return /^(joinchat|addstickers|share|proxy|iv|login)$/i.test(n) ? null : n;
}

export function pageUrl(channel: string, before?: number, q?: string): string {
  const p = new URLSearchParams();
  if (before) p.set("before", String(before));
  if (q) p.set("q", q);
  const qs = p.toString();
  return `https://t.me/s/${channel}${qs ? `?${qs}` : ""}`;
}

const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const htmlText = (s: string) => decode(s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+\n/g, "\n").trim();

/** "2.14M" -> 2140000, "29.7K" -> 29700, "512" -> 512. */
export function parseCount(s: string | null | undefined): number | null {
  if (s == null) return null;
  const m = String(s).replace(/,/g, "").trim().match(/^([\d.]+)\s*([KMB])?$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

/** The inner HTML of the first element with this class, matching nested divs. */
function innerOf(html: string, cls: string): string | null {
  const start = html.search(new RegExp(`<div class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`));
  if (start < 0) return null;
  const open = html.indexOf(">", start) + 1;
  let depth = 1, i = open;
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = open;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return html.slice(open, m.index);
    i = re.lastIndex;
  }
  void i;
  return null;
}

export interface Channel {
  username: string;
  url: string;
  title: string | null;
  description: string | null;
  subscribers: number | null;
  photos: number | null;
  videos: number | null;
  files: number | null;
  links: number | null;
  verified: boolean;
  avatarUrl: string | null;
}

export function parseChannel(html: string, username: string): Channel | null {
  const header = innerOf(html, "tgme_channel_info");
  if (!header) return null;
  const counters: Record<string, number | null> = {};
  for (const m of header.matchAll(/<span class="counter_value">([^<]+)<\/span>\s*<span class="counter_type">([^<]+)<\/span>/g)) counters[m[2].trim().replace(/s$/, "")] = parseCount(m[1]);
  const desc = innerOf(header, "tgme_channel_info_description");
  const uname = header.match(/tgme_channel_info_header_username"><a href="https:\/\/t\.me\/([^"]+)"/)?.[1] ?? username;
  return {
    username: uname,
    url: `https://t.me/${uname}`,
    title: (() => {
      const t = header.match(/tgme_channel_info_header_title"><span[^>]*>([\s\S]*?)<\/span>/)?.[1];
      return t ? htmlText(t) : null;
    })(),
    description: desc ? htmlText(desc) : null,
    subscribers: counters.subscriber ?? null,
    photos: counters.photo ?? null,
    videos: counters.video ?? null,
    files: counters.file ?? null,
    links: counters.link ?? null,
    verified: /verified-icon/.test(header),
    avatarUrl: header.match(/tgme_page_photo_image[^>]*><img src="([^"]+)"/)?.[1] ?? null,
  };
}

export interface Post {
  postId: number;
  channel: string;
  url: string;
  date: string | null;
  text: string | null;
  views: number | null;
  edited: boolean;
  authorSignature: string | null;
  forwardedFrom: string | null;
  replyToUrl: string | null;
  links: string[];
  hashtags: string[];
  photos: string[];
  videoThumbnails: string[];
  hasVideo: boolean;
  hasDocument: boolean;
  hasPoll: boolean;
  linkPreview: { url: string | null; title: string | null; site: string | null } | null;
  reactions: number | null;
  paidStars: number | null;
}

const bg = (s: string) => [...s.matchAll(/background-image:url\('([^']+)'\)/g)].map((m) => m[1]);

export function parsePosts(html: string): Post[] {
  const out: Post[] = [];
  const parts = html.split(/<div class="tgme_widget_message_wrap[^"]*">/).slice(1);
  for (const p of parts) {
    const dp = p.match(/data-post="([A-Za-z0-9_]+)\/(\d+)"/);
    if (!dp) continue;
    const textHtml = innerOf(p, "tgme_widget_message_text");
    const text = textHtml ? htmlText(textHtml) : null;
    const links = textHtml ? [...new Set([...textHtml.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => decode(m[1])).filter((u) => /^https?:/.test(u)))] : [];
    const preview = innerOf(p, "tgme_widget_message_link_preview") ?? null;
    const previewHref = p.match(/<a class="tgme_widget_message_link_preview" href="([^"]+)"/)?.[1] ?? null;
    let reactions: number | null = null, paid: number | null = null;
    const rx = innerOf(p, "tgme_widget_message_reactions");
    if (rx) {
      reactions = 0;
      for (const m of rx.matchAll(/<span class="tgme_reaction( tgme_reaction_paid)?">[\s\S]*?([\d.]+[KMB]?)<\/span>/g)) {
        const n = parseCount(m[2]) ?? 0;
        if (m[1]) paid = (paid ?? 0) + n;
        else reactions += n;
      }
    }
    const meta = p.match(/<span class="tgme_widget_message_meta">([\s\S]*?)<\/span>\s*<\/div>/)?.[1] ?? "";
    out.push({
      postId: Number(dp[2]),
      channel: dp[1],
      url: `https://t.me/${dp[1]}/${dp[2]}`,
      date: p.match(/<time datetime="([^"]+)"/)?.[1] ? new Date(p.match(/<time datetime="([^"]+)"/)![1]).toISOString() : null,
      text,
      views: parseCount(p.match(/<span class="tgme_widget_message_views">([^<]+)<\/span>/)?.[1]),
      edited: /\bedited\b/.test(meta),
      authorSignature: (() => {
        const a = p.match(/tgme_widget_message_from_author"[^>]*>([^<]+)</)?.[1];
        return a ? decode(a).trim() : null;
      })(),
      forwardedFrom: (() => {
        const f = p.match(/tgme_widget_message_forwarded_from_name"[^>]*>(?:<span[^>]*>)?([^<]+)/)?.[1];
        return f ? decode(f).trim() : null;
      })(),
      replyToUrl: p.match(/<a class="tgme_widget_message_reply" href="([^"]+)"/)?.[1] ?? null,
      links,
      hashtags: text ? [...new Set(text.match(/#[\p{L}\p{N}_]+/gu) ?? [])] : [],
      photos: bg((p.match(/<a class="tgme_widget_message_photo_wrap[^>]*>/g) ?? []).join(" ")),
      videoThumbnails: bg((p.match(/<i class="tgme_widget_message_video_thumb"[^>]*>/g) ?? []).join(" ")),
      hasVideo: /tgme_widget_message_video_player|tgme_widget_message_roundvideo/.test(p),
      hasDocument: /tgme_widget_message_document/.test(p),
      hasPoll: /tgme_widget_message_poll/.test(p),
      linkPreview: preview || previewHref
        ? {
            url: previewHref ? decode(previewHref) : null,
            title: (() => {
              const t = preview ? innerOf(preview, "link_preview_title") : null;
              return t ? htmlText(t) : null;
            })(),
            site: (() => {
              const t = preview ? innerOf(preview, "link_preview_site_name") : null;
              return t ? htmlText(t) : null;
            })(),
          }
        : null,
      reactions,
      paidStars: paid,
    });
  }
  return out;
}
