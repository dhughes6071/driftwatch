/**
 * Client for the Google Ads Transparency Center (adstransparency.google.com).
 *
 * The site's own front end calls a handful of JSON-over-POST endpoints under
 * /anji/_/rpc/. Requests and answers are protobuf-style objects with numbered
 * keys; the numbers below were mapped against the live site in Nov 2026:
 *
 *   SearchService/SearchSuggestions  advertiser lookup by name
 *   SearchService/SearchCreatives    ads, by advertiser ids or by domain, with filters
 *   LookupService/GetCreativeById    one ad's variations, countries and payer
 *
 * Google answers too many requests from one IP with a redirect to its
 * /sorry/ page. The client then switches to a new proxy session (a new IP)
 * and backs off; it never tries to solve the challenge.
 */
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";
import regions from "./regions.json" with { type: "json" };

const ORIGIN = "https://adstransparency.google.com";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export const FORMATS = { TEXT: 1, IMAGE: 2, VIDEO: 3 } as const;
export const FORMAT_NAMES: Record<number, string> = { 1: "TEXT", 2: "IMAGE", 3: "VIDEO" };
/** Platform codes, read from the site's own requests for each filter option. */
export const PLATFORMS = { PLAY: 1, MAPS: 2, SEARCH: 3, SHOPPING: 4, YOUTUBE: 5 } as const;

type Region = { id: number; name: string };
const REGIONS = regions as Record<string, Region>;
const REGION_BY_ID = new Map(Object.entries(REGIONS).map(([code, r]) => [r.id, code]));

/** "US", "us", "United States" or "united states" -> Google's country id; "" / "anywhere" -> null. */
export function regionId(input: string | undefined): number | null {
  const s = (input ?? "").trim();
  if (!s || /^(anywhere|all|any|worldwide|global)$/i.test(s)) return null;
  const byCode = REGIONS[s.toUpperCase()];
  if (byCode) return byCode.id;
  const lower = s.toLowerCase();
  for (const r of Object.values(REGIONS)) if (r.name.toLowerCase() === lower) return r.id;
  if (/^(uk|great britain)$/i.test(s)) return REGIONS.GB.id;
  if (/^(usa|united states of america|america)$/i.test(s)) return REGIONS.US.id;
  throw new Error(`Unknown region "${s}". Use a two-letter country code such as US, GB or DE, a country name, or leave it empty for all countries.`);
}

export const regionCode = (id: number): string | null => REGION_BY_ID.get(id) ?? null;

export class Blocked extends Error {}

export interface ClientOptions {
  /** Returns a proxy URL for a session id, or undefined for a direct connection. */
  proxyUrl?: (session: string) => Promise<string | undefined>;
  timeoutMs?: number;
  maxAttempts?: number;
  /** Pause between requests on one session, so a single IP stays well under Google's limit. */
  minGapMs?: number;
  log?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

/** Sends one POST and returns status, location and body. */
type Post = (path: string, body: string, agent: https.Agent | undefined, timeoutMs: number) => Promise<{ status: number; location?: string; body: string }>;

const realPost: Post = (path, body, agent, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      `${ORIGIN}/anji/_/rpc/${path}?authuser=`,
      {
        method: "POST",
        agent,
        timeout: timeoutMs,
        headers: {
          "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
          "content-length": String(Buffer.byteLength(body)),
          "user-agent": UA,
          "accept-language": "en-US,en;q=0.9",
          origin: ORIGIN,
          referer: `${ORIGIN}/`,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    req.end(body);
  });

/** GET with compression (ad preview scripts are ~400 KB raw, ~80 KB compressed). */
const realGet = (url: string, agent: https.Agent | undefined, timeoutMs: number) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = https.get(url, { agent, timeout: timeoutMs, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip" } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("error", reject);
      res.on("end", () => {
        try {
          const raw = Buffer.concat(chunks);
          const body = String(res.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw) : raw;
          resolve({ status: res.statusCode ?? 0, body: body.toString("utf8") });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
  });

export class GatClient {
  private sessionNo = 0;
  private agent: https.Agent | undefined;
  private agentReady = false;
  private lastAt = 0;
  requests = 0;
  rotations = 0;
  private readonly o: Required<Omit<ClientOptions, "proxyUrl">> & Pick<ClientOptions, "proxyUrl">;

  private post: Post;

  constructor(opts: ClientOptions = {}, post: Post = realPost) {
    this.post = post;
    this.o = {
      proxyUrl: opts.proxyUrl,
      timeoutMs: opts.timeoutMs ?? 30_000,
      maxAttempts: opts.maxAttempts ?? 7,
      minGapMs: opts.minGapMs ?? 250,
      log: opts.log ?? (() => {}),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async ensureAgent() {
    if (this.agentReady) return;
    const url = this.o.proxyUrl ? await this.o.proxyUrl(`gat_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
    this.agent = url ? (new HttpsProxyAgent(url) as unknown as https.Agent) : undefined;
    this.agentReady = true;
  }

  private rotate() {
    this.sessionNo++;
    this.rotations++;
    this.agentReady = false;
  }

  /** GET a page (an ad preview), switching IP when Google refuses (it answers 429 after a few per IP). */
  async getText(url: string, get = realGet): Promise<string> {
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      await this.ensureAgent();
      this.requests++;
      try {
        const r = await get(url, this.agent, this.o.timeoutMs);
        if (r.status === 200) return r.body;
        lastErr = `HTTP ${r.status}`;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
      this.rotate();
      await this.o.sleep(Math.min(10_000, 400 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`ad preview failed after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }

  async rpc<T = any>(path: string, req: unknown): Promise<T> {
    const body = "f.req=" + encodeURIComponent(JSON.stringify(req));
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      await this.ensureAgent();
      const wait = this.lastAt + this.o.minGapMs - Date.now();
      if (wait > 0) await this.o.sleep(wait);
      this.lastAt = Date.now();
      this.requests++;
      try {
        const r = await this.post(path, body, this.agent, this.o.timeoutMs);
        if (r.status === 200) {
          try {
            return JSON.parse(r.body) as T;
          } catch {
            lastErr = "answer was not JSON";
          }
        } else if (r.status === 400) {
          // A malformed request stays malformed; retrying won't help.
          throw new Error(`Google rejected the request (HTTP 400) for ${path}`);
        } else {
          lastErr = r.location?.includes("/sorry") ? "rate-limited by Google" : `HTTP ${r.status}`;
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("Google rejected")) throw err;
        lastErr = err instanceof Error ? err.message : String(err);
      }
      this.o.log(`${path}: ${lastErr} (attempt ${attempt}/${this.o.maxAttempts}); switching IP`);
      this.rotate();
      await this.o.sleep(Math.min(20_000, 500 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`${path} failed after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }
}

// ---------------------------------------------------------------- requests

export interface CreativeFilters {
  advertiserIds?: string[];
  domain?: string;
  region?: number | null;
  platform?: number | null;
  format?: number | null;
  /** YYYYMMDD, inclusive */
  from?: number | null;
  /** YYYYMMDD, inclusive */
  to?: number | null;
}

export function creativesRequest(f: CreativeFilters, pageSize: number, pageToken?: string) {
  const q: Record<string, unknown> = {};
  if (f.region) q["8"] = [f.region];
  // The site always sends this (an empty website when searching by advertiser); without it Google
  // quietly scopes "anywhere" searches to the US.
  q["12"] = { "1": f.domain ?? "", "2": true };
  if (f.advertiserIds?.length) q["13"] = { "1": f.advertiserIds };
  if (f.platform) q["14"] = [f.platform];
  if (f.format) q["4"] = f.format;
  if (f.from && f.to) {
    q["6"] = f.from;
    q["7"] = f.to;
  }
  return { "2": pageSize, "3": q, ...(pageToken ? { "4": pageToken } : {}), "7": { "1": 1, "2": 0, "3": f.region ?? 2840 } };
}

export interface AdvertiserHit {
  advertiserId: string;
  advertiserName: string;
  advertiserCountry: string | null;
  adCountMin: number | null;
  adCountMax: number | null;
  verified: boolean;
}

export function parseSuggestions(raw: any): AdvertiserHit[] {
  const out: AdvertiserHit[] = [];
  for (const s of raw?.["1"] ?? []) {
    const a = s?.["1"];
    if (!a?.["2"]) continue;
    const range = a["4"]?.["2"];
    out.push({
      advertiserId: String(a["2"]),
      advertiserName: String(a["1"] ?? ""),
      advertiserCountry: a["3"] ? String(a["3"]) : null,
      adCountMin: range?.["1"] != null ? Number(range["1"]) : null,
      adCountMax: range?.["2"] != null ? Number(range["2"]) : null,
      verified: a["5"] === true,
    });
  }
  return out;
}

const toIso = (t: any): string | null => (t?.["1"] ? new Date(Number(t["1"]) * 1000).toISOString() : null);

export interface Ad {
  advertiserId: string;
  advertiserName: string | null;
  creativeId: string;
  format: string | null;
  firstShown: string | null;
  lastShown: string | null;
  daysShown: number | null;
  domain: string | null;
  imageUrl: string | null;
  previewUrl: string | null;
  adUrl: string;
}

export function parseCreative(c: any, regionCodeForLink: string | null): Ad {
  const content = c?.["3"] ?? {};
  const html: string | undefined = content?.["3"]?.["2"];
  const img = html?.match(/src="([^"]+)"/)?.[1] ?? null;
  const adv = String(c["1"]);
  const cr = String(c["2"]);
  return {
    advertiserId: adv,
    advertiserName: c["12"] != null ? String(c["12"]) : null,
    creativeId: cr,
    format: FORMAT_NAMES[c["4"]] ?? null,
    firstShown: toIso(c["6"]),
    lastShown: toIso(c["7"]),
    daysShown: c["13"] != null ? Number(c["13"]) : null,
    domain: c["14"] != null ? String(c["14"]) : null,
    imageUrl: img ? img.replace(/&amp;/g, "&") : null,
    previewUrl: content?.["1"]?.["4"] ?? null,
    adUrl: `${ORIGIN}/advertiser/${adv}/creative/${cr}${regionCodeForLink ? `?region=${regionCodeForLink}` : ""}`,
  };
}

export interface CreativePage {
  ads: Ad[];
  nextPageToken: string | null;
  totalMin: number | null;
  totalMax: number | null;
}

export function parseCreativePage(raw: any, regionCodeForLink: string | null): CreativePage {
  return {
    ads: (raw?.["1"] ?? []).map((c: any) => parseCreative(c, regionCodeForLink)),
    nextPageToken: raw?.["2"] ? String(raw["2"]) : null,
    totalMin: raw?.["4"] != null ? Number(raw["4"]) : null,
    totalMax: raw?.["5"] != null ? Number(raw["5"]) : null,
  };
}

export interface AdDetails {
  variationCount: number;
  variationPreviewUrls: string[];
  shownIn: { country: string | null; countryId: number; lastShownDate: string | null }[];
  paidBy: string | null;
}

const ymd = (n: any): string | null => {
  const s = String(n ?? "");
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};

export function parseDetails(raw: any): AdDetails {
  const d = raw?.["1"] ?? {};
  const variations: any[] = d["5"] ?? [];
  return {
    variationCount: variations.length,
    variationPreviewUrls: variations.map((v) => v?.["1"]?.["4"] ?? v?.["3"]?.["2"]?.match(/src="([^"]+)"/)?.[1]).filter(Boolean),
    shownIn: (d["17"] ?? []).map((r: any) => ({ country: regionCode(Number(r["1"])), countryId: Number(r["1"]), lastShownDate: ymd(r["5"]) })),
    paidBy: d["22"]?.["1"] != null ? String(d["22"]["1"]) : null,
  };
}

export const detailsRequest = (advertiserId: string, creativeId: string, region: number | null) => ({
  "1": advertiserId,
  "2": creativeId,
  "5": { "1": 1, "2": 0, "3": region ?? 2840 },
});

export const suggestionsRequest = (text: string) => ({ "1": text, "2": 10, "3": 10 });
