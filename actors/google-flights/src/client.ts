/**
 * Fetches Google Flights result pages through rotating proxy sessions.
 * A refused page (429, /sorry, a consent redirect, or a page without flight
 * data) switches to a new proxy session (new IP) and backs off; the client
 * never tries to solve a challenge.
 */
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export class Blocked extends Error {}

export interface ClientOptions {
  proxyUrl?: (session: string) => Promise<string | undefined>;
  timeoutMs?: number;
  maxAttempts?: number;
  log?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

type Get = (url: string, agent: https.Agent | undefined, timeoutMs: number) => Promise<{ status: number; location?: string; body: string }>;

const realGet: Get = (url, agent, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent,
        timeout: timeoutMs,
        headers: {
          "user-agent": UA,
          "accept-language": "en-US,en;q=0.9",
          // Compressed pages are about 8x smaller, and proxy traffic is billed per GB.
          "accept-encoding": "gzip, br",
          // Google's "reject all" consent choice, so EU IPs get results instead of the consent page.
          cookie: "SOCS=CAI",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const enc = String(res.headers["content-encoding"] ?? "");
            const buf = enc.includes("br") ? zlib.brotliDecompressSync(raw) : enc.includes("gzip") ? zlib.gunzipSync(raw) : raw;
            resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: buf.toString("utf8") });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timed out after ${timeoutMs} ms`)));
    req.on("error", reject);
  });

export class FlightsClient {
  private sessionNo = 0;
  private agent: https.Agent | undefined;
  private ready = false;
  private get: Get;
  requests = 0;
  rotations = 0;
  private readonly o: Required<Omit<ClientOptions, "proxyUrl">> & Pick<ClientOptions, "proxyUrl">;

  constructor(opts: ClientOptions = {}, get: Get = realGet) {
    this.get = get;
    this.o = {
      proxyUrl: opts.proxyUrl,
      timeoutMs: opts.timeoutMs ?? 45_000,
      maxAttempts: opts.maxAttempts ?? 6,
      log: opts.log ?? (() => {}),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async session() {
    if (this.ready) return;
    const url = this.o.proxyUrl ? await this.o.proxyUrl(`flights_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
    this.agent = url ? (new HttpsProxyAgent(url) as unknown as https.Agent) : undefined;
    this.ready = true;
  }

  /** Returns a results page that contains flight data (checked by `isResults`). */
  async page(url: string, isResults: (html: string) => boolean): Promise<string> {
    let lastErr = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      try {
        await this.session();
        this.requests++;
        const r = await this.get(url, this.agent, this.o.timeoutMs);
        if (r.status === 200 && isResults(r.body)) return r.body;
        lastErr =
          r.status === 200 ? "page without flight data"
          : r.location?.includes("consent.google") ? "consent page"
          : r.status === 429 || r.location?.includes("/sorry") ? "rate-limited by Google"
          : `HTTP ${r.status}`;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
      this.o.log(`${lastErr} (attempt ${attempt}/${this.o.maxAttempts}); switching IP`);
      this.sessionNo++;
      this.rotations++;
      this.ready = false;
      await this.o.sleep(Math.min(15_000, 800 * 2 ** (attempt - 1)));
    }
    throw new Blocked(`Google Flights didn't answer after ${this.o.maxAttempts} attempts: ${lastErr}`);
  }
}
