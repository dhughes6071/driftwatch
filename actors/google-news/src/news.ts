/**
 * Google News, from its public RSS feeds (mapped Nov 2026, test/fixtures):
 *  - search:  news.google.com/rss/search?q=...  (up to 100 articles; Google's
 *    search operators work, e.g. when:7d, after:2026-01-01, site:bbc.com);
 *  - topics:  news.google.com/rss/headlines/section/topic/TECHNOLOGY redirects
 *    to the locale's /rss/topics/<id> feed; top stories: /rss.
 * Article links are Google redirect links. The real URL comes from the
 * article page's signature (data-n-a-sg / data-n-a-ts) and one "Fbv4je"
 * batchexecute call.
 */

export const TOPICS = ["WORLD", "NATION", "BUSINESS", "TECHNOLOGY", "ENTERTAINMENT", "SPORTS", "SCIENCE", "HEALTH"] as const;
export type Topic = (typeof TOPICS)[number] | "TOP";

/** "US:en" / "DE:de" / "IN:hi" -> the hl, gl and ceid parameters Google News uses. */
export function locale(edition: string): { hl: string; gl: string; ceid: string; query: string } {
  const [glRaw, langRaw] = (edition || "US:en").split(":");
  const gl = (glRaw || "US").toUpperCase();
  const lang = langRaw || "en";
  // English and Spanish editions use the regional language code (en-US, es-419...); the feed accepts plain codes too.
  const hl = lang.includes("-") ? lang : lang === "en" ? `en-${gl}` : lang;
  const ceid = `${gl}:${lang}`;
  return { hl, gl, ceid, query: `hl=${encodeURIComponent(hl)}&gl=${gl}&ceid=${encodeURIComponent(ceid)}` };
}

export function searchUrl(q: string, edition: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${locale(edition).query}`;
}

export function topicUrl(topic: Topic, edition: string): string {
  return topic === "TOP"
    ? `https://news.google.com/rss?${locale(edition).query}`
    : `https://news.google.com/rss/headlines/section/topic/${topic}?${locale(edition).query}`;
}

/** A topic or section link copied from news.google.com -> its RSS feed. */
export function feedFromLink(link: string, edition: string): string | null {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  if (!u.hostname.endsWith("news.google.com")) return null;
  const m = u.pathname.match(/^(?:\/rss)?\/(topics|stories)\/([\w-]+)/);
  if (!m) return null;
  const q = u.search.includes("hl=") ? u.search.slice(1) : locale(edition).query;
  return `https://news.google.com/rss/${m[1]}/${m[2]}?${q}`;
}

/** Adds Google's date operators to a query. */
export function withDates(q: string, opts: { when?: string; from?: string; to?: string }): string {
  let out = q.trim();
  if (opts.from) out += ` after:${opts.from}`;
  if (opts.to) out += ` before:${opts.to}`;
  if (!opts.from && !opts.to && opts.when && opts.when !== "any") out += ` when:${opts.when}`;
  return out;
}

export interface Article {
  title: string;
  source: string | null;
  sourceUrl: string | null;
  publishedAt: string | null;
  googleNewsUrl: string;
  articleId: string;
  related: { title: string; source: string | null; googleNewsUrl: string }[];
}

const unescape = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const tag = (item: string, name: string) => item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1];

export function parseFeed(xml: string): { title: string | null; articles: Article[] } {
  const title = tag(xml.split("<item>")[0], "title");
  const articles: Article[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const link = unescape(tag(it, "link") ?? "").trim();
    const source = tag(it, "source");
    const sourceUrl = it.match(/<source url="([^"]+)"/)?.[1] ?? null;
    let t = unescape(tag(it, "title") ?? "").trim();
    const src = source ? unescape(source).trim() : null;
    // Titles end with " - Source"; the source is its own field.
    if (src && t.endsWith(` - ${src}`)) t = t.slice(0, -(src.length + 3));
    const pub = tag(it, "pubDate");
    const desc = unescape(tag(it, "description") ?? "");
    const related = [...desc.matchAll(/<li><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>(?:&nbsp;|\s)*(?:<font[^>]*>([\s\S]*?)<\/font>)?/g)]
      .map((r) => ({ googleNewsUrl: r[1], title: unescape(r[2]).trim(), source: r[3] ? unescape(r[3]).trim() : null }))
      .filter((r) => r.googleNewsUrl !== link);
    articles.push({
      title: t,
      source: src,
      sourceUrl,
      publishedAt: pub ? new Date(pub).toISOString() : null,
      googleNewsUrl: link,
      articleId: link.match(/articles\/([^?]+)/)?.[1] ?? (tag(it, "guid") ?? ""),
      related,
    });
  }
  return { title: title ? unescape(title) : null, articles };
}

/** Signature and timestamp from an article page, needed to decode its link. */
export function articleSignature(html: string): { sg: string; ts: number } | null {
  const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
  const ts = html.match(/data-n-a-ts="(\d+)"/)?.[1];
  return sg && ts ? { sg, ts: Number(ts) } : null;
}

/** One batchexecute body that decodes several articles at once. */
export function decodeBody(items: { id: string; sg: string; ts: number }[]): string {
  const reqs = items.map((a, i) => [
    "Fbv4je",
    JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], a.id, a.ts, a.sg]),
    null,
    // Each request gets its own id so answers can be matched back (Google echoes it in the answer).
    String(i + 1),
  ]);
  return "f.req=" + encodeURIComponent(JSON.stringify([reqs]));
}

/** Decoded URLs by position in the request (0-based). */
export function parseDecoded(body: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of body.split("\n")) {
    if (!line.startsWith("[[")) continue;
    let arr: any[];
    try {
      arr = JSON.parse(line);
    } catch {
      continue;
    }
    for (const e of arr) {
      if (e?.[0] !== "wrb.fr" || e?.[1] !== "Fbv4je" || typeof e[2] !== "string") continue;
      try {
        const inner = JSON.parse(e[2]);
        // Our request ids are "1", "2"...; an answer without one (a single request) goes in order.
        const id = Number(e[6]);
        if (inner?.[0] === "garturlres" && typeof inner[1] === "string") out.set(id >= 1 ? id - 1 : out.size, inner[1]);
      } catch {
        /* skip */
      }
    }
  }
  return out;
}
