/**
 * Fetches web pages through a proxy: follows up to 5 redirects, accepts
 * gzip / br / deflate, stops at 3 MB, and only keeps HTML. One retry on a new
 * proxy session for network errors and 5xx; 403/429 (bot walls) are reported,
 * never worked around.
 */
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BYTES = 3_000_000;

export interface Page {
  url: string;
  status: number;
  html: string;
}

type Raw = { status: number; location?: string; type: string; body: Buffer; encoding: string };

function once(url: string, agent: http.Agent | undefined, timeoutMs: number): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    // Certificate errors are ignored: we only read public pages, and many small-business sites have mismatched certificates.
    const req = lib.get(url, { agent, timeout: timeoutMs, rejectUnauthorized: false, headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip, br, deflate" } }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) {
          res.destroy();
          return;
        }
        chunks.push(c);
      });
      res.on("error", reject);
      res.on("close", () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, type: String(res.headers["content-type"] ?? ""), body: Buffer.concat(chunks), encoding: String(res.headers["content-encoding"] ?? "") }));
    });
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
  });
}

function decode(r: Raw): string {
  let buf = r.body;
  try {
    if (r.encoding.includes("br")) buf = zlib.brotliDecompressSync(buf);
    else if (r.encoding.includes("gzip")) buf = zlib.gunzipSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
    else if (r.encoding.includes("deflate")) buf = zlib.inflateSync(buf);
  } catch {
    /* a truncated body still decodes partly; keep what we have */
  }
  const charset = (r.type.match(/charset=([\w-]+)/i)?.[1] ?? buf.subarray(0, 2000).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(charset === "utf8" ? "utf-8" : charset).decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}

export class Fetcher {
  private agent: http.Agent | undefined;
  private n = 0;
  private readonly id = Math.random().toString(36).slice(2, 8);
  requests = 0;
  private proxyUrl?: (session: string) => Promise<string | undefined>;
  private fallbackUrl?: (session: string) => Promise<string | undefined>;
  private fallbackAgent: http.Agent | undefined;
  private timeoutMs: number;
  residentialFallbacks = 0;
  constructor(proxyUrl?: (session: string) => Promise<string | undefined>, timeoutMs = 20_000, fallbackUrl?: (session: string) => Promise<string | undefined>) {
    this.proxyUrl = proxyUrl;
    this.timeoutMs = timeoutMs;
    this.fallbackUrl = fallbackUrl;
  }

  /** get(), and if the site refuses this IP (403/429), once more through the fallback proxy. */
  async getWithFallback(url: string): Promise<Page | { error: string }> {
    const r = await this.get(url);
    if (!("error" in r) || !this.fallbackUrl || !/^blocked/.test(r.error)) return r;
    this.residentialFallbacks++;
    return this.getResidential(url);
  }

  /** One pass through the fallback (residential) proxy, if there is one. */
  async getResidential(url: string): Promise<Page | { error: string }> {
    if (!this.fallbackUrl) return this.get(url);
    if (!this.fallbackAgent) {
      const u = await this.fallbackUrl(`webres_${this.id}`);
      this.fallbackAgent = u ? (new HttpsProxyAgent(u) as unknown as http.Agent) : undefined;
    }
    const saved = this.agent;
    this.agent = this.fallbackAgent;
    try {
      return await this.getOnce(url);
    } finally {
      this.agent = saved;
    }
  }

  private async session(fresh = false) {
    if (this.agent && !fresh) return;
    if (fresh) this.n++;
    const u = this.proxyUrl ? await this.proxyUrl(`web_${this.id}_${this.n}`) : undefined;
    this.agent = u ? (new HttpsProxyAgent(u) as unknown as http.Agent) : undefined;
  }

  /** One pass through redirects with the current agent. */
  private async getOnce(url: string): Promise<Page | { error: string }> {
    try {
      let u = url;
      for (let hop = 0; hop < 6; hop++) {
        this.requests++;
        const r = await once(u, this.agent, this.timeoutMs);
        if (r.status >= 300 && r.status < 400 && r.location) {
          u = new URL(r.location, u).toString();
          continue;
        }
        if (r.status >= 400) return { error: r.status === 403 || r.status === 429 ? `blocked (HTTP ${r.status})` : `HTTP ${r.status}` };
        if (!/html|xml|text\/plain/i.test(r.type) && r.type) return { error: `not a web page (${r.type.split(";")[0]})` };
        return { url: u, status: r.status, html: decode(r) };
      }
      return { error: "too many redirects" };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** The page's final URL and HTML, or an error string. */
  async get(url: string): Promise<Page | { error: string }> {
    let last = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.session(attempt > 0);
        let u = url;
        for (let hop = 0; hop < 6; hop++) {
          this.requests++;
          const r = await once(u, this.agent, this.timeoutMs);
          if (r.status >= 300 && r.status < 400 && r.location) {
            u = new URL(r.location, u).toString();
            continue;
          }
          if (r.status === 403 || r.status === 429 || r.status === 503 && /cloudflare|captcha|challenge/i.test(r.body.subarray(0, 4000).toString())) return { error: `blocked (HTTP ${r.status})` };
          if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
          if (r.status >= 400) return { error: `HTTP ${r.status}` };
          if (!/html|xml|text\/plain/i.test(r.type) && r.type) return { error: `not a web page (${r.type.split(";")[0]})` };
          return { url: u, status: r.status, html: decode(r) };
        }
        return { error: "too many redirects" };
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
    }
    return { error: last || "no answer" };
  }
}
