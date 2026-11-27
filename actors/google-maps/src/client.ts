/**
 * Small HTTP client with rotating proxy sessions (copied from google-play-reviews;
 * here `accept` also gets the redirect location). A refusal (429, 403,
 * Google's /sorry page, 5xx, a network error, or an answer `accept` rejects)
 * switches to a new proxy session (new IP) and backs off. It never tries to
 * solve a challenge.
 */
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";

export class Blocked extends Error {}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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
        headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip", cookie: "SOCS=CAI", ...init.headers },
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

/** What `accept` returns: the value to keep, `retry` with a reason (new IP), or `{ gone }` for a definite "not found". */
export type Verdict<T> = { ok: T } | { retry: string } | { gone: string };

export class Client {
  private sessionNo = 0;
  // Unique per client: two clients created in the same millisecond must not share an IP (Google mixed their answers).
  private readonly id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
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
    const url = this.o.proxyUrl ? await this.o.proxyUrl(`apps_${this.id}_${this.sessionNo}`) : undefined;
    this.agent = url ? (new HttpsProxyAgent(url) as unknown as https.Agent) : undefined;
    this.ready = true;
  }

  rotate() {
    this.sessionNo++;
    this.rotations++;
    this.ready = false;
  }

  /** Returns the accepted value, or null when `accept` says the thing doesn't exist. */
  async fetch<T>(url: string, init: { body?: string; headers?: Record<string, string> }, accept: (status: number, body: string, location?: string) => Verdict<T>): Promise<T | null> {
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      try {
        await this.session();
        this.requests++;
        const r = await this.send(url, { body: init.body, headers: init.headers ?? {} }, this.agent, this.o.timeoutMs);
        this.bytes += r.bytes;
        if (r.status === 429 || r.location?.includes("/sorry") || /<title>Sorry/.test(r.body.slice(0, 600))) lastErr = "rate-limited";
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
      await this.o.sleep(Math.min(10_000, 500 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`No answer after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }
}
