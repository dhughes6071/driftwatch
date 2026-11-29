/**
 * Small HTTP client with rotating proxy sessions (copied from amazon; originally google-play-reviews).
 * A refusal (429, 403, 5xx, a bot check, a network error, or an answer `accept`
 * rejects) switches to a new proxy session (new IP) and backs off. After
 * `fallbackAfter` failed attempts it moves to the fallback proxy (for example
 * datacenter first, then residential). Redirects are followed. It never tries
 * to solve a challenge.
 */
import zlib from "node:zlib";
import { gotScraping } from "got-scraping";

export class Blocked extends Error {}

export interface ClientOptions {
  proxyUrl?: (session: string) => Promise<string | undefined>;
  /** Used from attempt `fallbackAfter + 1` on. */
  fallbackProxyUrl?: (session: string) => Promise<string | undefined>;
  fallbackAfter?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  log?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

export type Send = (
  url: string,
  init: { body?: string; method?: string; headers: Record<string, string> },
  proxyUrl: string | undefined,
  timeoutMs: number,
  session: object,
) => Promise<{ status: number; location?: string; body: string; bytes: number }>;

// got-scraping is Apify's standard HTTP client (Crawlee's default): browser-like headers and HTTP/2.
// Sites behind bot protection turn away Node's plain HTTPS client outright.
const realSend: Send = async (url, init, proxyUrl, timeoutMs, session) => {
  const r = await gotScraping({
    url,
    method: (init.method ?? (init.body ? "POST" : "GET")) as "GET",
    body: init.body,
    // Ask for gzip and unpack it here: residential proxy traffic is paid per byte.
    headers: { ...init.headers, "accept-encoding": "gzip, deflate, br" },
    decompress: false,
    proxyUrl,
    sessionToken: session,
    timeout: { request: timeoutMs },
    retry: { limit: 0 },
    throwHttpErrors: false,
    followRedirect: true,
    headerGeneratorOptions: { browsers: [{ name: "chrome", minVersion: 120 }], devices: ["desktop"], operatingSystems: ["macos", "windows"], locales: ["en-US"] },
  });
  const raw = r.rawBody;
  const enc = String(r.headers["content-encoding"] ?? "");
  let buf = raw;
  try {
    if (enc.includes("br")) buf = zlib.brotliDecompressSync(raw);
    else if (enc.includes("gzip")) buf = zlib.gunzipSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
    else if (enc.includes("deflate")) buf = zlib.inflateSync(raw);
  } catch {
    /* keep what we have */
  }
  return { status: r.statusCode, location: r.headers.location, body: buf.toString("utf8"), bytes: raw.length };
};

/** What `accept` returns: the value to keep, `retry` with a reason (new IP), or `{ gone }` for a definite "not found". */
export type Verdict<T> = { ok: T } | { retry: string } | { gone: string };

export class Client {
  private sessionNo = 0;
  private proxy: string | undefined;
  private token: object = {};
  private ready = false;
  requests = 0;
  rotations = 0;
  bytes = 0;
  fallbacks = 0;
  bytesFallback = 0;
  private onFallback = false;
  private readonly o: Required<Omit<ClientOptions, "proxyUrl" | "fallbackProxyUrl">> & Pick<ClientOptions, "proxyUrl" | "fallbackProxyUrl">;
  private send: Send;

  constructor(opts: ClientOptions = {}, send: Send = realSend) {
    this.send = send;
    this.o = {
      proxyUrl: opts.proxyUrl,
      fallbackProxyUrl: opts.fallbackProxyUrl,
      fallbackAfter: opts.fallbackAfter ?? 99,
      timeoutMs: opts.timeoutMs ?? 30_000,
      maxAttempts: opts.maxAttempts ?? 6,
      log: opts.log ?? (() => {}),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async session() {
    if (this.ready) return;
    const make = this.onFallback && this.o.fallbackProxyUrl ? this.o.fallbackProxyUrl : this.o.proxyUrl;
    const url = make ? await make(`ka_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
    this.proxy = url;
    this.token = {};
    this.ready = true;
  }

  rotate() {
    this.sessionNo++;
    this.rotations++;
    this.ready = false;
  }

  /** Returns the accepted value, or null when `accept` says the thing doesn't exist. */
  async fetch<T>(url: string, init: { body?: string; method?: string; headers?: Record<string, string> }, accept: (status: number, body: string, location?: string) => Verdict<T>): Promise<T | null> {
    let lastErr = "";
    let redirects = 0;
    // A fresh request starts on the main proxy again; the fallback is only for the stubborn ones.
    if (this.onFallback) {
      this.onFallback = false;
      this.ready = false;
    }
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      if (attempt === this.o.fallbackAfter + 1 && this.o.fallbackProxyUrl && !this.onFallback) {
        this.onFallback = true;
        this.fallbacks++;
        this.ready = false;
      }
      try {
        await this.session();
        this.requests++;
        const r = await this.send(url, { body: init.body, method: init.method, headers: init.headers ?? {} }, this.proxy, this.o.timeoutMs, this.token);
        this.bytes += r.bytes;
        if (this.onFallback) this.bytesFallback += r.bytes;
        if ((r.status === 301 || r.status === 302 || r.status === 303 || r.status === 307) && r.location && redirects < 5) {
          url = new URL(r.location, url).toString();
          redirects++;
          attempt--;
          continue;
        }
        if (r.status === 429) lastErr = "rate-limited";
        else if (r.status >= 500 || r.status === 403) lastErr = `HTTP ${r.status}`;
        else {
          const v = accept(r.status, r.body, r.location);
          if ("ok" in v) return v.ok;
          if ("gone" in v) return null;
          lastErr = v.retry;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
      this.o.log(`${lastErr} (attempt ${attempt}/${this.o.maxAttempts}); switching IP`);
      this.rotate();
      await this.o.sleep(Math.min(4_000, 300 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`No answer after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }
}
