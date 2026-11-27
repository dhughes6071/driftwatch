/**
 * Talks to YouTube's own JSON endpoints (the ones its apps use) through
 * rotating proxy sessions:
 *  - youtubei/v1/player with the Android app's client: video details and
 *    signed caption-track links (about 20-50 KB compressed per video);
 *  - api/timedtext: the captions themselves, as json3;
 *  - youtubei/v1/browse, /search and /navigation/resolve_url with the web
 *    client: channel, playlist and search listings.
 * A refusal (429, the /sorry page, "confirm you're not a bot", a network
 * error) switches to a new proxy session (new IP) and backs off. The client
 * never tries to solve a challenge.
 */
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";

export class Blocked extends Error {}

const WEB = { clientName: "WEB", clientVersion: "2.20261125.00.00", hl: "en", gl: "US" };
const ANDROID = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, osName: "Android", osVersion: "11", hl: "en", gl: "US" };
const WEB_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ANDROID_UA = "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";

export interface ClientOptions {
  proxyUrl?: (session: string) => Promise<string | undefined>;
  timeoutMs?: number;
  maxAttempts?: number;
  log?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

export type Send = (
  url: string,
  init: { body?: string; headers: Record<string, string> },
  agent: https.Agent | undefined,
  timeoutMs: number,
) => Promise<{ status: number; location?: string; body: string; bytes: number }>;

const realSend: Send = (url, init, agent, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: init.body ? "POST" : "GET",
        agent,
        timeout: timeoutMs,
        headers: {
          "accept-language": "en-US,en;q=0.9",
          // Proxy traffic is billed per GB; compressed answers are 4-8x smaller.
          "accept-encoding": "gzip",
          cookie: "SOCS=CAI",
          ...(init.body ? { "content-type": "application/json" } : {}),
          ...init.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const buf = String(res.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw) : raw;
            resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: buf.toString("utf8"), bytes: raw.length });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
    if (init.body) req.write(init.body);
    req.end();
  });

/** Answers that mean "this IP is being refused", as opposed to "this video has a problem". */
const BOT_CHECK = /confirm you.?re not a bot|sign in to confirm/i;

export class YouTubeClient {
  private sessionNo = 0;
  private agent: https.Agent | undefined;
  private ready = false;
  requests = 0;
  rotations = 0;
  bytes = 0;
  private readonly o: Required<Omit<ClientOptions, "proxyUrl">> & Pick<ClientOptions, "proxyUrl">;
  private send: Send;

  constructor(opts: ClientOptions = {}, send: Send = realSend) {
    this.send = send;
    this.o = {
      proxyUrl: opts.proxyUrl,
      timeoutMs: opts.timeoutMs ?? 30_000,
      maxAttempts: opts.maxAttempts ?? 6,
      log: opts.log ?? (() => {}),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async session() {
    if (this.ready) return;
    const url = this.o.proxyUrl ? await this.o.proxyUrl(`yt_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
    this.agent = url ? (new HttpsProxyAgent(url) as unknown as https.Agent) : undefined;
    this.ready = true;
  }

  /** Switches to a new IP. */
  rotate() {
    this.sessionNo++;
    this.rotations++;
    this.ready = false;
  }

  /**
   * Sends a request until `accept` says the answer is usable. `accept` returns
   * true, or a reason string to retry on a new IP.
   */
  private async fetch<T>(url: string, init: { body?: string; headers: Record<string, string> }, accept: (status: number, body: string) => T | string): Promise<T> {
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      try {
        await this.session();
        this.requests++;
        const r = await this.send(url, init, this.agent, this.o.timeoutMs);
        this.bytes += r.bytes;
        if (r.status === 429 || r.location?.includes("/sorry") || /<title>Sorry/.test(r.body.slice(0, 600))) lastErr = "rate-limited by YouTube";
        else {
          const v = accept(r.status, r.body);
          if (typeof v !== "string") return v;
          lastErr = v;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
      this.o.log(`${lastErr} (attempt ${attempt}/${this.o.maxAttempts}); switching IP`);
      this.rotate();
      await this.o.sleep(Math.min(10_000, 500 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`YouTube didn't answer after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }

  private json(status: number, body: string): any | string {
    if (status >= 500 || status === 403) return `HTTP ${status}`;
    if (status !== 200) return { __status: status };
    try {
      return JSON.parse(body);
    } catch {
      return "unreadable answer";
    }
  }

  /** The Android app's player answer: video details and caption tracks. */
  async player(videoId: string): Promise<any> {
    const body = JSON.stringify({ context: { client: ANDROID }, videoId, contentCheckOk: true, racyCheckOk: true });
    return this.fetch(
      "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
      { body, headers: { "user-agent": ANDROID_UA, "x-youtube-client-name": "3", "x-youtube-client-version": ANDROID.clientVersion } },
      (s, b) => {
        const j = this.json(s, b);
        if (typeof j === "string") return j;
        const ps = j.playabilityStatus;
        if (ps?.status === "LOGIN_REQUIRED" && BOT_CHECK.test(`${ps.reason ?? ""} ${JSON.stringify(ps.errorScreen ?? "")}`)) return "bot check on this IP";
        return j;
      },
    );
  }

  /** A caption track as json3 text. An empty answer is retried once on a new IP, then returned as empty. */
  async timedtext(url: string): Promise<string> {
    let empties = 0;
    // Wrapped in an object: a bare string from `accept` means "retry on a new IP".
    const r = await this.fetch(url, { headers: { "user-agent": WEB_UA } }, (s, b) => {
      if (s === 404) return { body: "" };
      if (s !== 200) return `HTTP ${s}`;
      if (!b.trim()) return empties++ < 1 ? "empty caption answer" : { body: "" };
      return { body: b };
    });
    return r.body;
  }

  private web(endpoint: string, payload: Record<string, unknown>): Promise<any> {
    const body = JSON.stringify({ context: { client: WEB }, ...payload });
    return this.fetch(
      `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`,
      { body, headers: { "user-agent": WEB_UA, "x-youtube-client-name": "1", "x-youtube-client-version": WEB.clientVersion, origin: "https://www.youtube.com" } },
      (s, b) => this.json(s, b),
    );
  }

  browse(payload: { browseId?: string; params?: string; continuation?: string }) {
    return this.web("browse", payload);
  }

  search(payload: { query?: string; params?: string; continuation?: string }) {
    return this.web("search", payload);
  }

  /** The watch page's data call: video info, and comment pages through `continuation`. */
  next(payload: { videoId?: string; continuation?: string }) {
    return this.web("next", payload);
  }

  /** Turns an @handle, /c/ or /user/ link into a channel id. */
  async resolveChannel(url: string): Promise<string | null> {
    const j = await this.web("navigation/resolve_url", { url });
    const id = j?.endpoint?.browseEndpoint?.browseId;
    return typeof id === "string" && id.startsWith("UC") ? id : null;
  }
}
