/**
 * Careful fetching for the nightly crawl: paced, retried, and it says why it failed.
 *
 * Greenhouse answers 429 "Rate limit exceeded" after roughly 500 quick requests
 * (measured 25 Dec 2026: request 497, 17 s in, at 8 at once). From 15 to 25 Dec
 * that failed over 1,000 of our 2,114 boards every night, unnoticed because the
 * status was thrown away. The answer is to stay under the limit, not to push it.
 */

export interface PacerOptions {
  perSecond: number;
  /** After this many requests in a row stay refused through all their retries, stop asking. */
  maxGiveUps?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One host's request budget, shared by every worker that talks to it. */
export class Pacer {
  private nextAt = 0;
  private giveUps = 0;
  private readonly gapMs: number;
  private readonly maxGiveUps: number;
  private readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** Refusals (429s) so far, for the crawl log. */
  refused = 0;

  constructor(o: PacerOptions) {
    this.gapMs = 1000 / o.perSecond;
    this.maxGiveUps = o.maxGiveUps ?? 10;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? realSleep;
  }

  get stopped() {
    return this.giveUps >= this.maxGiveUps;
  }

  /** Resolves when this request may go out. */
  async take() {
    // Re-check after sleeping: a pause may have moved the queue meanwhile.
    for (;;) {
      const wait = this.nextAt - this.now();
      if (wait <= 0) break;
      await this.sleep(wait);
    }
    this.nextAt = Math.max(this.nextAt, this.now()) + this.gapMs;
  }

  /** A 429: nobody asks this host anything for `ms`. */
  pause(ms: number) {
    this.refused++;
    this.nextAt = Math.max(this.nextAt, this.now() + ms);
  }

  answered() {
    this.giveUps = 0;
  }

  gaveUp() {
    this.giveUps++;
  }
}

/** Greenhouse, all crawl requests together: 240 a minute, about half of what it allowed. */
export const greenhousePacer = new Pacer({ perSecond: 4 });

/** An HTTP answer that is not a success; `status` tells "gone" (404) from "refused" (429). */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "HttpError";
    this.status = status;
  }
}

/** Waits after a 429; Retry-After wins when it asks for longer. */
const LIMITED_WAITS = [30_000, 60_000, 60_000];
/** Waits after a network error, timeout, 5xx or unreadable reply. */
const FAULT_WAITS = [2_000, 5_000];
const MAX_WAIT = 5 * 60_000;

/** JSON from `url`, or an error saying what went wrong. */
export async function getJsonStrict<T>(
  url: string,
  o: { userAgent: string; pacer?: Pacer; timeoutMs?: number; sleep?: (ms: number) => Promise<void> },
): Promise<T> {
  const { pacer } = o;
  const sleep = o.sleep ?? pacer?.sleep ?? realSleep;
  let limited = 0;
  let faults = 0;
  for (;;) {
    if (pacer?.stopped) throw new Error("not asked: the site kept refusing requests (429)");
    await pacer?.take();
    let error: unknown;
    try {
      const res = await fetch(url, {
        headers: { "user-agent": o.userAgent, accept: "application/json" },
        // Longer than the Actors' 10 s: SpaceX's list is 43 MB and often missed that.
        signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
      });
      if (res.ok) {
        const body = (await res.json()) as T;
        pacer?.answered();
        return body;
      }
      void res.body?.cancel().catch(() => {}); // free the connection; nothing to wait for
      error = new HttpError(res.status);
      if (res.status === 429) {
        const wait = LIMITED_WAITS[limited++];
        if (wait === undefined) {
          pacer?.gaveUp();
          throw error;
        }
        const asked = Number(res.headers.get("retry-after")) * 1000 || 0;
        const ms = Math.min(Math.max(wait, asked), MAX_WAIT);
        if (pacer) pacer.pause(ms);
        else await sleep(ms);
        continue;
      }
      if (res.status < 500) {
        pacer?.answered();
        throw error; // gone or not public: asking again will not help
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      error = err;
    }
    const wait = FAULT_WAITS[faults++];
    if (wait === undefined) throw error;
    await sleep(wait);
  }
}
