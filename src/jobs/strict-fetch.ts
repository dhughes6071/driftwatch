/**
 * Careful fetching for the nightly crawl: paced, retried, and it says why it failed.
 *
 * Greenhouse allows 500 requests per clock minute per IP address, then answers
 * 429 "Rate limit exceeded" until the minute turns (measured 25 Dec 2026). From 15 to 25 Dec
 * that failed over 1,000 of our 2,114 boards every night, unnoticed because the
 * status was thrown away. The answer is to stay under the limit, not to push it.
 */

/** What getJsonStrict needs from whoever guards a host's limit. */
export interface Gate {
  readonly stopped: boolean;
  sleep: (ms: number) => Promise<void>;
  take(): Promise<void>;
  pause(ms: number): void;
  answered(): void;
  gaveUp(): void;
}

export interface PacerOptions {
  perSecond: number;
  /** After this many requests in a row stay refused through all their retries, stop asking. */
  maxGiveUps?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One host's request budget, shared by every worker that talks to it. */
export class Pacer implements Gate {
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

/** Greenhouse, all crawl requests together: 240 a minute, about half of what it allows. */
export const greenhousePacer = new Pacer({ perSecond: 4 });

/**
 * A budget per clock minute, for the Actors' live searches: a few named
 * companies are never delayed, and a scan of every board waits for the next
 * minute instead of being refused.
 */
export class MinuteBudget implements Gate {
  private minute = -1;
  private used = 0;
  private blockedUntil = 0;
  private closed = false;
  private readonly perMinute: number;
  private readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly stopped = false;
  /** Requests that stayed refused through every retry. */
  unanswered = 0;

  constructor(o: { perMinute: number; now?: () => number; sleep?: (ms: number) => Promise<void> }) {
    this.perMinute = o.perMinute;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? realSleep;
  }

  async take() {
    for (;;) {
      if (this.closed) throw new Error("not asked: the run already has what it needs");
      const t = this.now();
      const minute = Math.floor(t / 60_000);
      if (minute !== this.minute) [this.minute, this.used] = [minute, 0];
      if (t >= this.blockedUntil && this.used < this.perMinute) {
        this.used++;
        return;
      }
      // Budget spent: on to the next minute, plus a second in case the two clocks differ.
      if (t >= this.blockedUntil) this.blockedUntil = (minute + 1) * 60_000 + 1_000;
      // Short naps, so close() is noticed.
      await this.sleep(Math.min(1_000, this.blockedUntil - t));
    }
  }

  /** A 429 (other runs can share this address): wait for the next minute, or longer if asked to. */
  pause(ms: number) {
    const t = this.now();
    const nextMinute = (Math.floor(t / 60_000) + 1) * 60_000 + 1_000;
    this.blockedUntil = Math.max(this.blockedUntil, nextMinute, ms > 60_000 ? t + ms : 0);
  }

  answered() {}

  gaveUp() {
    this.unanswered++;
  }

  /** The run is full: let go of everyone still waiting. */
  close() {
    this.closed = true;
  }
}

/** Greenhouse, live searches: a tenth under its limit. */
export const greenhouseBudget = new MinuteBudget({ perMinute: 450 });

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
  o: { userAgent: string; pacer?: Gate; timeoutMs?: number; sleep?: (ms: number) => Promise<void> },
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
