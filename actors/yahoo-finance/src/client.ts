/**
 * Yahoo Finance HTTP client. Yahoo's JSON endpoints want a "crumb" that is tied
 * to the session's cookies, so each session keeps a cookie jar and a crumb.
 * A refusal (401/403/429, "Invalid Crumb", 5xx, network error) starts a new
 * session on a new IP and backs off. Nothing is ever solved or bypassed.
 */
import { gotScraping } from "got-scraping";
import { CookieJar } from "tough-cookie";

export class Blocked extends Error {}

export interface ClientOptions {
  proxyUrl?: (session: string) => Promise<string | undefined>;
  maxAttempts?: number;
  timeoutMs?: number;
  log?: (msg: string) => void;
}

const HEADERS = { browsers: [{ name: "chrome" as const, minVersion: 120 }], devices: ["desktop" as const], operatingSystems: ["windows" as const, "macos" as const], locales: ["en-US"] };

export class YahooClient {
  private o: Required<Omit<ClientOptions, "proxyUrl">> & Pick<ClientOptions, "proxyUrl">;
  private jar = new CookieJar();
  private proxy: string | undefined;
  private crumb: string | null = null;
  private token = {};
  private sessionNo = 0;
  private ready = false;
  requests = 0;
  rotations = 0;
  bytes = 0;

  constructor(opts: ClientOptions = {}) {
    this.o = { proxyUrl: opts.proxyUrl, maxAttempts: opts.maxAttempts ?? 6, timeoutMs: opts.timeoutMs ?? 30_000, log: opts.log ?? (() => {}) };
  }

  private async get(url: string) {
    this.requests++;
    const r = await gotScraping({ url, proxyUrl: this.proxy, cookieJar: this.jar, sessionToken: this.token, headerGeneratorOptions: HEADERS, headers: { accept: "application/json,text/plain,*/*" }, throwHttpErrors: false, retry: { limit: 0 }, timeout: { request: this.o.timeoutMs }, followRedirect: true });
    this.bytes += r.rawBody?.length ?? 0;
    return r;
  }

  private async session(needCrumb: boolean) {
    if (!this.ready) {
      this.jar = new CookieJar();
      this.token = {};
      this.crumb = null;
      this.proxy = this.o.proxyUrl ? await this.o.proxyUrl(`yf_${Date.now().toString(36)}_${this.sessionNo}`) : undefined;
      this.ready = true;
    }
    if (needCrumb && !this.crumb) {
      // fc.yahoo.com sets the session cookie (it answers 404, which is expected); then ask for the crumb.
      await this.get("https://fc.yahoo.com/").catch(() => null);
      const r = await this.get("https://query1.finance.yahoo.com/v1/test/getcrumb");
      const c = r.body.trim();
      if (r.statusCode !== 200 || !c || c.length > 40 || /[<{ ]/.test(c)) throw new Error(`no crumb (HTTP ${r.statusCode})`);
      this.crumb = c;
    }
  }

  private rotate() {
    this.sessionNo++;
    this.rotations++;
    this.ready = false;
  }

  /** GET a JSON endpoint. `{crumb}` in the URL is replaced with the session's crumb. Returns null on 404. */
  async json<T = any>(url: string): Promise<T | null> {
    const needCrumb = url.includes("{crumb}");
    let last = "";
    for (let attempt = 1; attempt <= this.o.maxAttempts; attempt++) {
      try {
        await this.session(needCrumb);
        const r = await this.get(needCrumb ? url.replace("{crumb}", encodeURIComponent(this.crumb!)) : url);
        if (r.statusCode === 404) return null;
        if (r.statusCode === 200) {
          try {
            return JSON.parse(r.body) as T;
          } catch {
            last = "not JSON";
          }
        } else last = `HTTP ${r.statusCode}${/Invalid Crumb/i.test(r.body) ? " (invalid crumb)" : ""}`;
        if (r.statusCode === 400 && !/crumb/i.test(r.body)) return null; // a bad symbol or parameter, not a block
      } catch (err) {
        last = err instanceof Error ? err.message.split("\n")[0] : String(err);
      }
      this.o.log(`${last} (attempt ${attempt}/${this.o.maxAttempts}); new session`);
      this.rotate();
      await new Promise((r) => setTimeout(r, Math.min(4000, 300 * 2 ** (attempt - 1))));
    }
    throw new Blocked(`No answer after ${this.o.maxAttempts} attempts: ${last}`);
  }
}
