/**
 * YouTube channel details, mapped against live answers, Nov 2026 (test/fixtures):
 *  - the channel's browse answer: header (name, @handle, avatar, banner,
 *    verified badge) and the token for its "About" panel;
 *  - the About panel (browse continuation): description, country, exact total
 *    views, subscribers, video count, join date, links, and whether a business
 *    email exists behind sign-in (we only report that flag);
 *  - channel search (search with the "channels" filter): channelRenderer items.
 */

function* walk(o: any): Generator<any> {
  if (Array.isArray(o)) for (const x of o) yield* walk(x);
  else if (o && typeof o === "object") {
    yield o;
    for (const v of Object.values(o)) if (v && typeof v === "object") yield* walk(v);
  }
}
const find = (o: any, key: string) => {
  for (const x of walk(o)) if (key in x) return x[key];
  return undefined;
};
const text = (t: any): string | null => (typeof t === "string" ? t : t?.content ?? t?.simpleText ?? (Array.isArray(t?.runs) ? t.runs.map((r: any) => r.text).join("") : null));

/** "21.5M subscribers" -> 21500000, "5,924,745,915 views" -> 5924745915, "1.8K videos" -> 1800. */
export function parseCount(s: string | null | undefined): number | null {
  if (s == null) return null;
  if (/^\s*no\b/i.test(s)) return 0;
  const m = String(s).replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "Joined Mar 21, 2008" -> "2008-03-21". */
export function parseJoined(s: string | null | undefined): string | null {
  const m = String(s ?? "").match(/([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})/);
  if (!m || !MONTHS[m[1].toLowerCase()]) return null;
  return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** Emails written in a channel's public description. */
export function emailsIn(s: string | null | undefined): string[] {
  const found = String(s ?? "").match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  return [...new Set(found.map((e) => e.replace(/\.$/, "").toLowerCase()))];
}

export interface Header {
  channelId: string | null;
  name: string | null;
  handle: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  verified: boolean;
  keywords: string | null;
  isFamilySafe: boolean | null;
  aboutToken: string | null;
}

const biggest = (sources: any[] | undefined) => (Array.isArray(sources) && sources.length ? String(sources[sources.length - 1].url) : null);

export function parseHeader(browse: any): Header {
  const md = browse?.metadata?.channelMetadataRenderer ?? {};
  const h = find(browse, "pageHeaderViewModel");
  let handle: string | null = null;
  for (const o of walk(h?.metadata)) {
    const c = o?.text?.content;
    if (typeof c === "string" && c.startsWith("@")) {
      handle = c;
      break;
    }
  }
  let aboutToken: string | null = null;
  for (const o of walk(h?.description)) {
    const t = o?.continuationCommand?.token;
    if (typeof t === "string") {
      aboutToken = t;
      break;
    }
  }
  const titleJson = JSON.stringify(h?.title ?? "");
  return {
    channelId: md.externalId ?? null,
    name: md.title ?? text(h?.title?.dynamicTextViewModel?.text) ?? null,
    handle: handle ?? (typeof md.vanityChannelUrl === "string" ? md.vanityChannelUrl.match(/\/(@[^/?]+)/)?.[1] ?? null : null),
    avatarUrl: biggest(find(h?.image, "sources")) ?? biggest(md.avatar?.thumbnails),
    bannerUrl: biggest(find(h?.banner, "sources")),
    verified: /CHECK_CIRCLE|VERIFIED|BADGE_STYLE_TYPE_VERIFIED|Verified/i.test(titleJson),
    keywords: md.keywords ?? null,
    isFamilySafe: typeof md.isFamilySafe === "boolean" ? md.isFamilySafe : null,
    aboutToken,
  };
}

export interface About {
  description: string | null;
  country: string | null;
  subscribers: number | null;
  subscribersText: string | null;
  totalViews: number | null;
  videoCount: number | null;
  joinedDate: string | null;
  channelUrl: string | null;
  links: { title: string; url: string }[];
  hasHiddenBusinessEmail: boolean;
}

export function parseAbout(answer: any): About | null {
  const a = find(answer, "aboutChannelViewModel");
  if (!a) return null;
  const links = (a.links ?? [])
    .map((l: any) => l?.channelExternalLinkViewModel)
    .filter(Boolean)
    .map((l: any) => {
      const shown = text(l.link) ?? "";
      const direct = find(l.link, "urlEndpoint")?.url;
      // Most links go through youtube.com/redirect; the shown text is the real address.
      const url = direct && !/youtube\.com\/redirect/.test(direct) ? direct : shown ? (/^https?:\/\//.test(shown) ? shown : `https://${shown}`) : "";
      return { title: text(l.title) ?? "", url };
    })
    .filter((l: { url: string }) => l.url);
  const subs = text(a.subscriberCountText);
  return {
    description: a.description ?? null,
    country: a.country ?? null,
    subscribers: parseCount(subs),
    subscribersText: subs,
    totalViews: parseCount(text(a.viewCountText)),
    videoCount: parseCount(text(a.videoCountText)),
    joinedDate: parseJoined(text(a.joinedDateText)),
    channelUrl: typeof a.canonicalChannelUrl === "string" ? a.canonicalChannelUrl.replace(/^http:/, "https:") : null,
    links,
    hasHiddenBusinessEmail: !!a.signInForBusinessEmail,
  };
}

export interface SearchChannel {
  channelId: string;
  name: string | null;
  handle: string | null;
  subscribersText: string | null;
  descriptionSnippet: string | null;
}

/** Channels from a channel search answer, and the next page's token. */
export function parseChannelSearch(answer: any): { channels: SearchChannel[]; next: string | null } {
  const channels: SearchChannel[] = [];
  let next: string | null = null;
  for (const o of walk(answer)) {
    const r = o.channelRenderer;
    if (r?.channelId) {
      // YouTube now shows the @handle in subscriberCountText and the subscriber count in videoCountText.
      const a = text(r.subscriberCountText), b = text(r.videoCountText);
      const handle = [a, b].find((x) => x?.startsWith("@")) ?? null;
      const subs = [a, b].find((x) => x && /subscriber/i.test(x)) ?? null;
      channels.push({ channelId: r.channelId, name: text(r.title), handle, subscribersText: subs, descriptionSnippet: text(r.descriptionSnippet) });
    }
    const t = o.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (t) next = t;
  }
  const seen = new Set<string>();
  return { channels: channels.filter((c) => (seen.has(c.channelId) ? false : (seen.add(c.channelId), true))), next };
}
