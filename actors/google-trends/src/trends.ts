/**
 * Client and parsers for Google Trends (trends.google.com).
 *
 * The Explore page gets a list of "widgets" (each with a request and a token)
 * from /trends/api/explore, then fetches each widget's data from
 * /trends/api/widgetdata/<kind>. Answers start with ")]}'," before the JSON.
 * "Trending now" comes from Google's public RSS feed.
 *
 * Google answers too many requests from one IP with 429 or its /sorry page.
 * The client then switches to a new proxy session (new IP, new cookie) and
 * backs off; it never tries to solve a challenge.
 */
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";
import regions from "./regions.json" with { type: "json" };

const ORIGIN = "https://trends.google.com";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const REGIONS = regions as Record<string, { id: number; name: string }>;

export class Blocked extends Error {}

/** "US", "united states", "US-CA" -> Trends geo code; "" / "worldwide" -> "". */
export function geoCode(input: string | undefined): string {
  const s = (input ?? "").trim();
  if (!s || /^(worldwide|world|global|all|anywhere)$/i.test(s)) return "";
  if (/^[A-Za-z]{2}(-[A-Za-z0-9]{1,3}){0,2}$/.test(s) && REGIONS[s.slice(0, 2).toUpperCase()]) return s.toUpperCase();
  const lower = s.toLowerCase();
  for (const [code, r] of Object.entries(REGIONS)) if (r.name.toLowerCase() === lower) return code;
  if (/^(uk|great britain)$/i.test(s)) return "GB";
  if (/^(usa|united states of america|america)$/i.test(s)) return "US";
  throw new Error(`Unknown country "${s}". Use a two-letter code such as US, GB or DE (or a state such as US-CA), a country name, or leave it empty for worldwide.`);
}

export const TIME_RANGES = ["now 1-H", "now 4-H", "now 1-d", "now 7-d", "today 1-m", "today 3-m", "today 12-m", "today 5-y", "all"] as const;

/** Preset or "YYYY-MM-DD YYYY-MM-DD". */
export function timeRange(preset: string | undefined, custom: string | undefined): string {
  const c = (custom ?? "").trim();
  if (c) {
    const m = c.match(/^(\d{4}-\d{2}-\d{2})\s*(?:to|-|–|\s)\s*(\d{4}-\d{2}-\d{2})$/);
    if (!m) throw new Error(`Custom time range must look like "2025-01-01 2025-06-30", not "${c}".`);
    if (m[1] > m[2]) throw new Error("Custom time range starts after it ends.");
    return `${m[1]} ${m[2]}`;
  }
  const p = (preset ?? "today 12-m").trim();
  if (!(TIME_RANGES as readonly string[]).includes(p)) throw new Error(`Unknown time range "${p}".`);
  return p;
}

export interface ClientOptions {
  proxyUrl?: (session: string) => Promise<string | undefined>;
  timeoutMs?: number;
  maxAttempts?: number;
  minGapMs?: number;
  log?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

type Get = (url: string, agent: https.Agent | undefined, cookie: string, timeoutMs: number) => Promise<{ status: number; location?: string; body: string; setCookie: string[] }>;

const realGet: Get = (url, agent, cookie, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = https.get(
      url,
      // Compressed answers: proxy traffic is billed per GB, and Trends pages shrink about 5x.
      { agent, timeout: timeoutMs, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip, deflate, br", ...(cookie ? { cookie } : {}) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const enc = String(res.headers["content-encoding"] ?? "");
            const buf = enc.includes("br") ? zlib.brotliDecompressSync(raw) : enc.includes("gzip") ? zlib.gunzipSync(raw) : enc.includes("deflate") ? zlib.inflateSync(raw) : raw;
            resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: buf.toString("utf8"), setCookie: (res.headers["set-cookie"] as string[] | undefined) ?? [] });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
  });

export class TrendsClient {
  private sessionNo = 0;
  private agent: https.Agent | undefined;
  private cookie = "";
  private ready = false;
  private lastAt = 0;
  private get: Get;
  requests = 0;
  rotations = 0;
  private readonly o: Required<Omit<ClientOptions, "proxyUrl">> & Pick<ClientOptions, "proxyUrl">;

  constructor(opts: ClientOptions = {}, get: Get = realGet) {
    this.get = get;
    this.o = {
      proxyUrl: opts.proxyUrl,
      timeoutMs: opts.timeoutMs ?? 30_000,
      maxAttempts: opts.maxAttempts ?? 7,
      minGapMs: opts.minGapMs ?? 1_000,
      log: opts.log ?? (() => {}),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async session() {
    if (this.ready) return;
    const url = this.o.proxyUrl ? await this.o.proxyUrl(`trends_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
    this.agent = url ? (new HttpsProxyAgent(url) as unknown as https.Agent) : undefined;
    // Google refuses API calls without its NID cookie, and sets that cookie on the first answer
    // (even a refusal). Taking it from there avoids loading the 130 KB home page per IP.
    this.cookie = "";
    this.ready = true;
  }

  private rotate() {
    this.sessionNo++;
    this.rotations++;
    this.ready = false;
  }

  /** GET a URL; returns the body of a 200 answer. `notFoundOk` returns null for 400/404 (e.g. no data). */
  async fetch(url: string, notFoundOk = false): Promise<string | null> {
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      let gotFirstCookie = false;
      try {
        await this.session();
        const wait = this.lastAt + this.o.minGapMs - Date.now();
        if (wait > 0) await this.o.sleep(wait);
        this.lastAt = Date.now();
        this.requests++;
        const r = await this.get(url, this.agent, this.cookie, this.o.timeoutMs);
        if (!this.cookie && r.setCookie.length) {
          this.cookie = r.setCookie.map((c) => c.split(";")[0]).join("; ");
          gotFirstCookie = true;
        }
        if (r.status === 200) return r.body;
        if (notFoundOk && (r.status === 400 || r.status === 404)) return null;
        lastErr = r.status === 429 || r.location?.includes("/sorry") ? "rate-limited by Google" : `HTTP ${r.status}`;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
      if (gotFirstCookie) {
        // A new IP's first call is refused while the cookie is set; retry on the same IP with it.
        await this.o.sleep(1_000);
        continue;
      }
      this.o.log(`${url.slice(0, 80)}: ${lastErr} (attempt ${attempt}/${this.o.maxAttempts}); switching IP`);
      this.rotate();
      await this.o.sleep(Math.min(20_000, 600 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`Google Trends didn't answer after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }
}

/** Strips Google's ")]}'," guard and parses the JSON. */
export const guarded = (s: string): any => JSON.parse(s.slice(s.indexOf("{")));

// ---------------------------------------------------------------- explore

export interface ExploreQuery {
  terms: string[];
  geo: string;
  time: string;
  category: number;
  property: string;
}

export const exploreUrl = (q: ExploreQuery) =>
  `${ORIGIN}/trends/api/explore?hl=en-US&tz=0&req=${encodeURIComponent(
    JSON.stringify({ comparisonItem: q.terms.map((keyword) => ({ keyword, geo: q.geo, time: q.time })), category: q.category, property: q.property }),
  )}`;

export interface Widget {
  id: string;
  kind: "TIMESERIES" | "GEO_MAP" | "RELATED_QUERIES" | "RELATED_TOPICS";
  /** Which term a per-term widget belongs to; null for widgets covering all terms. */
  termIndex: number | null;
  url: string;
}

const PATHS: Record<string, string> = { TIMESERIES: "multiline", GEO_MAP: "comparedgeo", RELATED_QUERIES: "relatedsearches", RELATED_TOPICS: "relatedsearches" };

export function parseWidgets(explore: any, termCount: number): Widget[] {
  const out: Widget[] = [];
  for (const w of explore?.widgets ?? []) {
    const m = String(w.id ?? "").match(/^([A-Z_]+?)(?:_(\d+))?$/);
    const kind = m?.[1];
    if (!kind || !PATHS[kind] || !w.token) continue;
    let termIndex: number | null = m[2] != null ? Number(m[2]) : null;
    // With one term Google omits the suffix on related searches; they still belong to that term.
    if (termIndex == null && termCount === 1 && (kind === "RELATED_QUERIES" || kind === "RELATED_TOPICS")) termIndex = 0;
    out.push({
      id: w.id,
      kind: kind as Widget["kind"],
      termIndex,
      url: `${ORIGIN}/trends/api/widgetdata/${PATHS[kind]}?hl=en-US&tz=0&req=${encodeURIComponent(JSON.stringify(w.request))}&token=${w.token}`,
    });
  }
  return out;
}

export interface TimePoint {
  date: string;
  label: string;
  values: Record<string, number>;
  partial?: boolean;
}

export function parseTimeline(raw: any, terms: string[]): { points: TimePoint[]; averages: Record<string, number> | null } {
  const d = raw?.default ?? {};
  const points: TimePoint[] = (d.timelineData ?? []).map((p: any) => ({
    date: new Date(Number(p.time) * 1000).toISOString(),
    label: String(p.formattedTime ?? ""),
    values: Object.fromEntries(terms.map((t, i) => [t, Number(p.value?.[i] ?? 0)])),
    ...(p.isPartial ? { partial: true } : {}),
  }));
  const averages = Array.isArray(d.averages) && d.averages.length ? Object.fromEntries(terms.map((t, i) => [t, Number(d.averages[i] ?? 0)])) : null;
  return { points, averages };
}

export interface RegionValue {
  geoCode: string;
  geoName: string;
  values: Record<string, number>;
}

/** Regions with data, highest interest first. */
export function parseGeo(raw: any, terms: string[]): RegionValue[] {
  return (raw?.default?.geoMapData ?? [])
    .filter((g: any) => (g.hasData ?? []).some(Boolean))
    .map((g: any) => ({ geoCode: String(g.geoCode), geoName: String(g.geoName), values: Object.fromEntries(terms.map((t, i) => [t, Number(g.value?.[i] ?? 0)])) }))
    .sort((a: RegionValue, b: RegionValue) => Math.max(...Object.values(b.values)) - Math.max(...Object.values(a.values)));
}

export interface Related {
  top: { query: string; value: number }[];
  rising: { query: string; value: number; label: string }[];
}

/** Related queries (or topics): Google's "Top" list then its "Rising" list. */
export function parseRelated(raw: any): Related {
  const lists = raw?.default?.rankedList ?? [];
  const name = (k: any) => String(k.query ?? k.topic?.title ?? "") + (k.topic?.type ? ` (${k.topic.type})` : "");
  return {
    top: (lists[0]?.rankedKeyword ?? []).map((k: any) => ({ query: name(k), value: Number(k.value ?? 0) })),
    rising: (lists[1]?.rankedKeyword ?? []).map((k: any) => ({ query: name(k), value: Number(k.value ?? 0), label: String(k.formattedValue ?? "") })),
  };
}

export function exploreLink(q: ExploreQuery): string {
  const p = new URLSearchParams({ q: q.terms.join(","), date: q.time, ...(q.geo ? { geo: q.geo } : {}), ...(q.category ? { cat: String(q.category) } : {}), ...(q.property ? { gprop: q.property } : {}), hl: "en-US" });
  return `${ORIGIN}/trends/explore?${p.toString()}`;
}

// ---------------------------------------------------------------- trending now

export const trendingUrl = (geo: string) => `${ORIGIN}/trending/rss?geo=${encodeURIComponent(geo || "US")}`;

export interface Trend {
  title: string;
  approxTraffic: string;
  approxTrafficNumber: number | null;
  startedAt: string | null;
  picture: string | null;
  pictureSource: string | null;
  news: { title: string; url: string; source: string; picture: string | null }[];
}

const unxml = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").trim();
const tag = (s: string, t: string) => {
  const m = s.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`));
  return m ? unxml(m[1]) : null;
};

export function parseTrending(xml: string): Trend[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const traffic = tag(item, "ht:approx_traffic") ?? "";
    const n = traffic.replace(/[+,]/g, "");
    const pub = tag(item, "pubDate");
    return {
      title: tag(item, "title") ?? "",
      approxTraffic: traffic,
      approxTrafficNumber: /^\d+$/.test(n) ? Number(n) : /^\d+K$/i.test(n) ? Number(n.slice(0, -1)) * 1000 : /^\d+M$/i.test(n) ? Number(n.slice(0, -1)) * 1e6 : null,
      startedAt: pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString() : null,
      picture: tag(item, "ht:picture"),
      pictureSource: tag(item, "ht:picture_source"),
      news: [...item.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/g)].map(([, n]) => ({
        title: tag(n, "ht:news_item_title") ?? "",
        url: tag(n, "ht:news_item_url") ?? "",
        source: tag(n, "ht:news_item_source") ?? "",
        picture: tag(n, "ht:news_item_picture"),
      })),
    };
  });
}

/** "air fryer, instant pot" -> ["air fryer", "instant pot"] (Google compares up to 5). */
export function parseSearchLine(line: string): string[] {
  const terms = [...new Set(String(line ?? "").split(",").map((t) => t.trim()).filter(Boolean))];
  if (terms.length > 5) throw new Error(`"${line}" compares ${terms.length} terms; Google Trends compares at most 5.`);
  return terms;
}

// ---------------------------------------------------------------- trending now (full list)

/**
 * The Trending Now page (trends.google.com/trending) embeds its whole list in
 * AF_initDataCallback({key: 'ds:0', data: [null, [item, …]]}). Item fields,
 * mapped Nov 2026: [0] title, [2] geo, [3] [started unix s], [4] [ended unix s]
 * or null while active, [6] search volume, [8] growth %, [9] related searches,
 * [10] category ids, [12] normalized title. The RSS feed only carries the top 10.
 */
export const TRENDING_CATEGORIES: Record<number, string> = {
  1: "Autos and Vehicles", 2: "Beauty and Fashion", 3: "Business and Finance", 4: "Entertainment", 5: "Food and Drink",
  6: "Games", 7: "Health", 8: "Hobbies and Leisure", 9: "Jobs and Education", 10: "Law and Government", 11: "Other",
  13: "Pets and Animals", 14: "Politics", 15: "Science", 16: "Shopping", 17: "Sports", 18: "Technology",
  19: "Travel and Transportation", 20: "Climate",
};
export const TRENDING_HOURS = [4, 24, 48, 168] as const;

export const trendingPageUrl = (geo: string, hours: number) =>
  `${ORIGIN}/trending?geo=${encodeURIComponent(geo || "US")}&hours=${hours}&hl=en-US`;

export function embeddedData(html: string, key: string): any | null {
  for (const m of html.matchAll(/AF_initDataCallback\(\{key: '([^']+)'[\s\S]*?data:([\s\S]*?), sideChannel: \{\}\}\);/g)) {
    if (m[1] !== key) continue;
    try {
      return JSON.parse(m[2]);
    } catch {
      return null;
    }
  }
  return null;
}

export interface TrendingItem {
  title: string;
  searchVolume: number | null;
  approxTraffic: string;
  volumeGrowthPercent: number | null;
  startedAt: string | null;
  endedAt: string | null;
  active: boolean;
  relatedSearches: string[];
  categories: string[];
  categoryIds: number[];
}

/** "1M+", "200K+", "500+" as Google labels volumes. */
export function volumeLabel(n: number | null): string {
  if (n == null) return "";
  if (n >= 1e6) return `${n / 1e6}M+`.replace(".0M", "M");
  if (n >= 1e3) return `${n / 1e3}K+`;
  return `${n}+`;
}

export function parseTrendingPage(html: string): TrendingItem[] | null {
  const ds = embeddedData(html, "ds:0");
  if (!Array.isArray(ds?.[1])) return null;
  return (ds[1] as any[])
    .filter((it) => Array.isArray(it) && typeof it[0] === "string")
    .map((it) => {
      const vol = typeof it[6] === "number" ? it[6] : null;
      const ids: number[] = Array.isArray(it[10]) ? it[10].filter((x: any) => typeof x === "number") : [];
      const ts = (x: any) => (Array.isArray(x) && typeof x[0] === "number" ? new Date(x[0] * 1000).toISOString() : null);
      return {
        title: it[0],
        searchVolume: vol,
        approxTraffic: volumeLabel(vol),
        volumeGrowthPercent: typeof it[8] === "number" ? it[8] : null,
        startedAt: ts(it[3]),
        endedAt: ts(it[4]),
        active: !ts(it[4]),
        relatedSearches: Array.isArray(it[9]) ? it[9].filter((x: any) => typeof x === "string") : [],
        categories: ids.map((i) => TRENDING_CATEGORIES[i]).filter(Boolean),
        categoryIds: ids,
      };
    });
}
