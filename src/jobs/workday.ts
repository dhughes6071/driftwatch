// COPY of actors/workday-jobs/src/workday.ts -- keep identical below this line (test/jobs-workday.test.ts checks).
/**
 * Workday career-site client.
 *
 * Every Workday career site is a single-page app backed by a public JSON API
 * (`/wday/cxs/{tenant}/{site}/...`). The site's own robots.txt allows the site
 * and publishes a sitemap -- these listings exist to be found. We call the
 * same endpoints the page itself calls, with no login and no browser.
 *
 * Verified live 2026-09-26 against NVIDIA, Salesforce, TJX, AB InBev, White & Case.
 *
 * THREE QUIRKS THAT MAKE NAIVE WORKDAY SCRAPERS WRONG (all measured, not assumed):
 *
 *  1. `limit` above 20 is a hard HTTP 400.
 *  2. `total` is only reported on the first page (offset 0). Later pages say 0.
 *  3. On MANY sites (not all) `total` is capped at exactly 2,000, and offsets
 *     past 2,000 silently wrap back to the first page. NVIDIA reports 2,000 but
 *     has 2,650 -- a scraper that trusts `total` misses 650 roles and returns
 *     duplicates without any error. Other sites (Dollar Tree 23,636; TJX
 *     11,357) report their real count and page normally past 2,000.
 *
 * The fix for 3: a total of exactly 2,000 means "capped". Then split the
 * search by a facet (job category first) so every slice is under the cap,
 * recursing if one category is itself capped. Any other total is trusted.
 */

import https from "node:https";
import NAMES from "./names.json" with { type: "json" };
import { extractSalary, type Period, type Salary } from "./salary.ts";

/**
 * Display names for known Workday tenants ("ms" -> "Morgan Stanley").
 * Workday publishes no name field: these were read from each career site's
 * own description, one by one, for all 1,785 registry companies (26 Sep 2026).
 */
const COMPANY_NAMES: Record<string, string> = NAMES;

/** The company's display name, or its Workday id when we have not named it. */
export const companyName = (tenant: string): string => COMPANY_NAMES[tenant] ?? tenant;

export const PAGE = 20;
export const CAP = 2000;

/** Where one Workday career site lives. */
export interface Site {
  /** e.g. "nvidia.wd5.myworkdayjobs.com" or "wd1.myworkdaysite.com" */
  host: string;
  tenant: string;
  /** The career site id, e.g. "NVIDIAExternalCareerSite". Workday matches it case-insensitively (verified). */
  site: string;
}

/** One row of a list response. */
export interface Posting {
  /*
   * Optional, against appearances. Workday's list endpoint omits `title` on a
   * small number of postings -- 76 tenants hit it on 2026-11-25, including
   * maersk and abb. It was typed as a required string, so nothing forced a
   * null check, and `posting.title.trim()` threw partway through the page
   * loop. The throw escaped the collect() callback and aborted the rest of
   * that tenant's crawl: maersk lost 75 of 2,372 roles, rrhs lost 703.
   */
  title?: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
  remoteType?: string;
}

interface Facet {
  facetParameter: string;
  descriptor?: string;
  /** Some values are themselves nested facets -- see flattenFacets. */
  values?: Array<{ id?: string; descriptor?: string; count?: number }>;
}

interface ListResponse {
  total?: number;
  jobPostings?: Posting[];
  facets?: Facet[];
}

export interface Detail {
  title?: string;
  jobDescription?: string;
  location?: string;
  additionalLocations?: string[];
  postedOn?: string;
  startDate?: string;
  timeType?: string;
  remoteType?: string;
  jobReqId?: string;
  externalUrl?: string;
  country?: { descriptor?: string };
}

/** One job, normalized. Mirrors the main jobs actor's schema, plus Workday fields. */
export interface Job {
  /** Stable id: "workday:{tenant}:{jobReqId}" */
  id: string;
  ats: "workday";
  /** Workday's id for the company, e.g. "ms". Stable; use it to join or filter. */
  company: string;
  companySlug: string;
  /** Human-readable name, e.g. "Morgan Stanley". Falls back to the id for companies outside the registry. */
  companyName: string;
  careerSite: string;
  title: string;
  location: string | null;
  additionalLocations: string[];
  country: string | null;
  /** Location or workplace text itself says remote. Precise. */
  remote: boolean;
  /** Same as `remote` for Workday -- kept for schema parity with the main actor. */
  remoteEligible: boolean;
  /** The company's own workplace label, verbatim: "Remote", "Hybrid", "Office - Flexible"... */
  workplaceType: string | null;
  /** Workday "job family" / category, when the site publishes one. */
  department: string | null;
  /** ISO date. Exact when the description was fetched; derived from "Posted N Days Ago" otherwise. */
  postedAt: string | null;
  /** Workday's own relative label, e.g. "Posted 3 Days Ago". */
  postedOnText: string | null;
  url: string;
  description?: string;
  employmentType: string | null;
  jobReqId: string | null;
  /** Stated pay, read from the description (null when none is stated or no description was fetched). */
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: Period | null;
  /** Annualised (hour x 2,080, day x 260, week x 52, month x 12), same currency. */
  salaryAnnualMin: number | null;
  salaryAnnualMax: number | null;
  /** The text the pay was read from, for checking. */
  salaryText: string | null;
}

export type Fetch = typeof fetch;

/**
 * `fetch` over node:https. Workday's Cloudflare answers Node's built-in fetch
 * (undici) with a 429 "cf-mitigated: challenge" on most requests since about
 * 16 Nov 2026, while node:https and curl with identical headers, from the same
 * IP at the same moment, get 200 (17 Nov: fetch 1/10, https 10/10, interleaved).
 * Responses are small JSON, so the body is buffered.
 */
export const httpsFetch: Fetch = (input, init = {}) =>
  new Promise<Response>((resolve, reject) => {
    const body = typeof init.body === "string" ? init.body : undefined;
    const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
    if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body));
    const req = https.request(
      String(input),
      { method: init.method ?? "GET", headers, agent: httpsAgent, signal: init.signal ?? undefined },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", reject);
        res.on("end", () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(", ") : v);
          const status = res.statusCode ?? 0;
          // Response refuses a body on 204/304.
          resolve(new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks), { status, headers: h }));
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32 });

const UA = "workday-jobs-actor/0.1 (+public career-site listings)";
const MAX_DESC = 8_000;

// ------------------------------------------------------------------ URLs

/**
 * Turn anything a user might paste -- a career site, a single job, with or
 * without a locale segment -- into the site it belongs to.
 *
 *   https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite
 *   https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/...
 *   https://wd1.myworkdaysite.com/recruiting/tjx/TJX_EXTERNAL
 */
export function parseCareerSiteUrl(raw: string): Site | null {
  let u: URL;
  try {
    u = new URL(raw.trim().startsWith("http") ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  // A leading locale ("en-US", "fr-FR", "de") is presentation, not identity.
  if (parts[0] && /^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0])) parts.shift();

  const jobs = host.match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
  if (jobs && parts[0]) return { host, tenant: jobs[1], site: parts[0] };

  if (/^wd\d+\.myworkdaysite\.com$/.test(host) && parts[0] === "recruiting" && parts[1] && parts[2]) {
    return { host, tenant: parts[1], site: parts[2] };
  }
  return null;
}

export const apiBase = (s: Site) => `https://${s.host}/wday/cxs/${s.tenant}/${s.site}`;

export const publicBase = (s: Site) =>
  s.host.endsWith(".myworkdaysite.com")
    ? `https://${s.host}/recruiting/${s.tenant}/${s.site}`
    : `https://${s.host}/${s.site}`;

// ------------------------------------------------------------------ HTTP

/**
 * Rate limit, measured 17 Oct 2026: Workday's career sites sit behind
 * Cloudflare, which allows roughly 12-13 requests a second from one IP across
 * ALL *.myworkdayjobs.com sites together (wd1 and wd5 share it), and answers
 * the rest with HTTP 429 (a "cf-mitigated: challenge" page, no Retry-After).
 * Going over it for ~45 s brings a spell where nearly every request gets 429.
 * The nightly crawl ran ~36 requests at once and got 429 on 43% of them, so
 * 437 sites lost a page or two even after 4 retries and were not loaded.
 *
 * So every request now waits its turn in a per-domain pace (11 a second was
 * clean for 3 minutes; the crawl uses that, the Actor a little less), which
 * slows down further on each 429 and creeps back up as requests succeed.
 */
export const DEFAULT_RATE = 10;
/** Never pace slower than this: a site that 429s everything still finishes in hours, not days. */
const MIN_RATE = 5;
/** 429: this many tries, waiting Retry-After or 2, 4, 8, 16, 32, 60 s (with jitter). */
const TRIES_429 = 7;
/** 5xx and network errors: this many tries, 1, 2, 4 s apart -- a site that is down fails fast. */
const TRIES_ERROR = 4;

export interface ClientOptions {
  /** Requests per second per Workday domain (myworkdayjobs.com, myworkdaysite.com), shared by every site. */
  ratePerSecond?: number;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

/** Spaces requests to one domain evenly; slows down on 429, speeds back up on success. */
export class Pacer {
  private readonly max: number;
  private readonly now: () => number;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  rate: number;
  private nextAt = 0;

  constructor(max: number, now: () => number, sleepImpl: (ms: number) => Promise<void>) {
    this.max = max;
    this.rate = max;
    this.now = now;
    this.sleepImpl = sleepImpl;
  }

  /** Resolves when it is this request's turn. */
  async turn(): Promise<void> {
    const t = this.now();
    const at = Math.max(t, this.nextAt);
    this.nextAt = at + 1000 / this.rate;
    if (at > t) await this.sleepImpl(at - t);
  }

  ok() {
    // +1 request/s per 50 successes, back up to the configured pace.
    this.rate = Math.min(this.max, this.rate + 0.02);
  }

  /** A 429: slow down by a fifth, and let nothing through for `pauseMs`. */
  limited(pauseMs: number) {
    this.rate = Math.max(Math.min(MIN_RATE, this.max), this.rate * 0.8);
    this.nextAt = Math.max(this.nextAt, this.now() + pauseMs);
  }
}

/** Retry-After as milliseconds (seconds or an HTTP date), or null. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const t = Date.parse(header);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}

/** "nvidia.wd5.myworkdayjobs.com" -> "myworkdayjobs.com": the rate limit is per domain, not per host. */
const domainOf = (url: string) => new URL(url).hostname.split(".").slice(-2).join(".");

export class WorkdayClient {
  // Plain fields, not parameter properties: Node's type stripping rejects those.
  private readonly fetchImpl: Fetch;
  private readonly timeoutMs: number;
  private readonly rate: number;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly pacers = new Map<string, Pacer>();
  /** Requests answered 429, and list/detail calls that still failed after every retry (for logs). */
  readonly counts = { requests: 0, limited: 0, failed: 0 };
  /**
   * Epoch ms after which no request starts and no 429 wait begins that would run past it.
   * Apify's daily test (17 Nov 2026) timed out at 5 minutes with the run still
   * listing NVIDIA in 429 back-offs of up to 2 minutes each.
   */
  deadline = Infinity;

  constructor(fetchImpl: Fetch = httpsFetch, timeoutMs = 30_000, opts: ClientOptions = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.rate = opts.ratePerSecond ?? DEFAULT_RATE;
    this.sleepImpl = opts.sleep ?? sleep;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
  }

  private pacer(url: string): Pacer {
    const d = domainOf(url);
    let p = this.pacers.get(d);
    if (!p) this.pacers.set(d, (p = new Pacer(this.rate, this.now, this.sleepImpl)));
    return p;
  }

  /** JSON request with retries on 429/5xx. Returns null on a definitive miss (404/422) or when retries run out. */
  private async json<T>(url: string, body?: unknown): Promise<T | null> {
    const pacer = this.pacer(url);
    // 0.5x-1.5x, so pages that failed together do not all come back together.
    const jitter = (ms: number) => Math.round(ms * (0.5 + this.random()));
    let limited = 0;
    let errors = 0;
    while (limited < TRIES_429 && errors < TRIES_ERROR) {
      await pacer.turn();
      if (this.now() >= this.deadline) return null;
      this.counts.requests++;
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: body ? "POST" : "GET",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "user-agent": UA,
            // Node's fetch sends "Accept-Language: *" by default, and Workday answers
            // that with HTTP 500 since 17 Oct 2026 (the nightly crawl got 44k of ~780k roles).
            "accept-language": "en-US",
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch {
        if (++errors < TRIES_ERROR) await this.sleepImpl(1000 * 2 ** (errors - 1));
        continue;
      }
      if (res.ok) {
        pacer.ok();
        try {
          return (await res.json()) as T;
        } catch {
          return null;
        }
      }
      // Free the connection: an unread body keeps the socket busy.
      await res.body?.cancel().catch(() => {});
      if (res.status === 429) {
        this.counts.limited++;
        const wait = retryAfterMs(res.headers.get("retry-after"), this.now()) ?? jitter(Math.min(60_000, 2000 * 2 ** limited));
        limited++;
        pacer.limited(Math.min(wait, 5000));
        if (this.now() + Math.min(wait, 120_000) >= this.deadline) return null;
        if (limited < TRIES_429) await this.sleepImpl(Math.min(wait, 120_000));
        continue;
      }
      if (res.status >= 500) {
        if (++errors < TRIES_ERROR) await this.sleepImpl(1000 * 2 ** (errors - 1));
        continue;
      }
      return null; // 400/404/422: the site or job does not exist -- retrying will not help
    }
    this.counts.failed++;
    return null;
  }

  async page(site: Site, applied: Record<string, string[]>, offset: number, searchText = "") {
    return this.json<ListResponse>(`${apiBase(site)}/jobs`, {
      appliedFacets: applied,
      limit: PAGE,
      offset,
      searchText,
    });
  }

  async detail(site: Site, externalPath: string): Promise<Detail | null> {
    const r = await this.json<{ jobPostingInfo?: Detail }>(`${apiBase(site)}${externalPath}`);
    return r?.jobPostingInfo ?? null;
  }

  /**
   * Walk every posting on a site, each delivered once, with its category when known.
   *
   * Always splits by job category when the site has one -- that costs one
   * request per category and is what gives every row a `department`. Beyond
   * that it only splits further when a slice hits the 2,000 cap.
   *
   * Requests run in parallel up to `concurrency`: TJX needs ~3,300 location
   * slices, which is half an hour one at a time and a few minutes this way.
   *
   * `onPosting` returns true to stop early (the caller has enough); requests
   * already in flight finish, no new ones start.
   */
  async collect(
    site: Site,
    opts: {
      searchText?: string;
      concurrency?: number;
      onPosting: (posting: Posting, category: string | null) => boolean | void;
      onIncomplete?: (why: string) => void;
      /** A list page that did not load (after retries): the walk is missing an unknown number of postings. */
      onPageFailed?: () => void;
    },
  ): Promise<void> {
    const seen = new Set<string>();
    const searchText = opts.searchText ?? "";
    const gate = semaphore(opts.concurrency ?? 6);
    let stopped = false;

    const page = (applied: Record<string, string[]>, offset: number) =>
      // Checked when the request reaches the front of the queue, not when it
      // was queued -- otherwise every page queued before the stop still runs.
      gate(() => (stopped || this.now() >= this.deadline ? Promise.resolve(null) : this.page(site, applied, offset, searchText)));

    const emit = (rows: Posting[], category: string | null) => {
      for (const p of rows) {
        if (stopped) return;
        if (seen.has(p.externalPath)) continue;
        seen.add(p.externalPath);
        if (opts.onPosting(p, category)) stopped = true;
      }
    };

    const walk = async (
      applied: Record<string, string[]>,
      category: string | null,
      depth: number,
    ): Promise<void> => {
      const first = await page(applied, 0);
      if (!first && !stopped) opts.onPageFailed?.();
      if (!first || stopped) return;
      const total = first.total ?? 0;
      if (total === 0) return;

      // Exactly CAP means Workday stopped counting; anything else is the real count.
      const mustSplit = total === CAP;
      const facet = depth < 4 ? chooseSplit(first.facets ?? [], applied, total) : null;

      if (facet && (mustSplit || (depth === 0 && facet.facetParameter === "jobFamilyGroup"))) {
        await Promise.all(
          (facet.values ?? [])
            .filter((v) => v.id && v.count)
            .map((v) =>
              walk(
                { ...applied, [facet.facetParameter]: [v.id!] },
                facet.facetParameter === "jobFamilyGroup" ? (v.descriptor ?? null) : category,
                depth + 1,
              ),
            ),
        );
        return;
      }

      if (mustSplit) {
        opts.onIncomplete?.(`${site.tenant}/${site.site}: a capped slice (2,000+ jobs) had no filter left to split it; got the first ${CAP}`);
      }

      // Plain paging.
      emit(first.jobPostings ?? [], category);
      // On a capped slice, never page past the cap: beyond it Workday wraps to page one.
      const last = mustSplit ? CAP : total;
      const offsets: number[] = [];
      for (let o = PAGE; o < last; o += PAGE) offsets.push(o);
      // Emit each page as it lands, so a caller that has enough stops the rest.
      await Promise.all(
        offsets.map((o) =>
          page(applied, o).then((r) => {
            if (!r && !stopped) opts.onPageFailed?.();
            emit(r?.jobPostings ?? [], category);
          }),
        ),
      );
    };

    await walk({}, null, 0);
  }
}

/**
 * Workday nests some facets one level down (locations sit inside a
 * "locationMainGroup" wrapper). Flatten so they can be split on too -- for
 * TJX the location facet is the only one that breaks up an 8,000-job slice.
 */
export function flattenFacets(facets: Facet[]): Facet[] {
  const out: Facet[] = [];
  for (const f of facets) {
    out.push(f);
    for (const v of f.values ?? []) {
      const nested = v as unknown as Facet;
      if (nested.facetParameter && Array.isArray(nested.values)) out.push(...flattenFacets([nested]));
    }
  }
  return out;
}

/**
 * Pick the facet to split a result set by.
 *
 * Only facets whose counts add up to the whole set qualify -- anything else
 * would silently drop the jobs it does not cover (TJX's full/part-time facet
 * misses 20 of 10,872). Among those:
 *
 *  1. job category, because it also becomes the `department` field (a
 *     still-capped category is split again one level down);
 *  2. otherwise the facet that gets every slice under the cap in the fewest
 *     requests;
 *  3. otherwise the one with the smallest biggest slice, and recurse.
 */
export function chooseSplit(
  facets: Facet[],
  applied: Record<string, string[]>,
  total: number,
): Facet | null {
  const usable = flattenFacets(facets)
    .filter((f) => !applied[f.facetParameter])
    .map((f) => {
      const vals = (f.values ?? []).filter((v) => v.id && typeof v.count === "number");
      const sum = vals.reduce((a, v) => a + (v.count ?? 0), 0);
      const max = Math.max(0, ...vals.map((v) => v.count ?? 0));
      return { f: { ...f, values: vals }, n: vals.length, sum, max };
    })
    .filter((x) => x.n >= 2 && x.sum >= total && x.max < total);

  const category = usable.find((x) => x.f.facetParameter === "jobFamilyGroup");
  if (category) return category.f;

  const oneLevel = usable.filter((x) => x.max < CAP).sort((a, b) => a.n - b.n)[0];
  if (oneLevel) return oneLevel.f;
  return usable.sort((a, b) => a.max - b.max)[0]?.f ?? null;
}

/** Run at most `n` of the given tasks at once. */
function semaphore(n: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await task();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

/**
 * Location keyword test. Short keywords (state/country codes like "NY", "TX",
 * "UK") must match as whole words: as substrings, "NY" matches "Germany" and
 * "Albany", "CA" matches "Jamaica". Longer keywords match anywhere.
 */
export function locationMatcher(keywords: string[]): (text: string | null | undefined) => boolean {
  const tests = keywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .map((k) => {
      if (k.length > 3) return (t: string) => t.includes(k);
      const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`);
      return (t: string) => re.test(t);
    });
  /*
   * Accepts a missing value because Workday omits `title` on some postings
   * (see Posting.title). Called with undefined this used to throw inside the
   * preFilter and take down the run. Absent text matches nothing, which is
   * the right answer: a role with no title does not match a title keyword.
   */
  return (text) => {
    if (!text) return false;
    const t = text.toLowerCase();
    return tests.some((f) => f(t));
  };
}

// ------------------------------------------------------------------ normalize

const REMOTE_RE = /\bremote\b|\bwork from home\b|\bwfh\b|\bvirtual\b|\banywhere\b/i;

/** "Posted Today" / "Posted Yesterday" / "Posted 5 Days Ago" -> ISO date. "30+ Days" is unknowable -> null. */
export function parsePostedOn(text: string | undefined, now = new Date()): string | null {
  if (!text) return null;
  const t = text.toLowerCase();
  let days: number | null = null;
  if (t.includes("today")) days = 0;
  else if (t.includes("yesterday")) days = 1;
  else {
    const m = t.match(/(\d+)(\+)?\s*days?\s*ago/);
    if (m && !m[2]) days = Number(m[1]);
  }
  if (days === null) return null;
  const d = new Date(now.getTime() - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Minimum age in days implied by "Posted N Days Ago" / "Posted 30+ Days Ago". Null when unknown. */
export function minAgeDays(text: string | undefined): number | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (t.includes("today")) return 0;
  if (t.includes("yesterday")) return 1;
  const m = t.match(/(\d+)\+?\s*days?\s*ago/);
  return m ? Number(m[1]) : null;
}

export function toText(html: string | undefined | null): string {
  if (!html) return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;| /g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, MAX_DESC);
}

/**
 * The posting's title, trimmed, or null when Workday gave us none.
 *
 * A role with no title cannot be sold to anyone, so callers should skip it --
 * but skipping one posting must never cost us the rest of the tenant's crawl.
 * See the note on Posting.title.
 */
export function postingTitle(d: Detail | null, p: Posting): string | null {
  const t = (d?.title ?? p.title ?? "").trim();
  return t.length ? t : null;
}

export function normalize(
  site: Site,
  p: Posting,
  category: string | null,
  d: Detail | null,
  now = new Date(),
): Job {
  // Never throws: a titleless posting yields "" here and is dropped by the
  // caller, rather than killing the rest of the tenant's crawl.
  const title = postingTitle(d, p) ?? "";
  const reqId = d?.jobReqId ?? p.bulletFields?.[0] ?? null;
  const location = d?.location ?? (p.locationsText && !/^\d+ locations?$/i.test(p.locationsText) ? p.locationsText : null);
  const additional = d?.additionalLocations ?? [];
  const workplace = d?.remoteType ?? p.remoteType ?? null;
  const remote = REMOTE_RE.test([location, ...additional, workplace ?? ""].join(" "));
  const postedOnText = d?.postedOn ?? p.postedOn ?? null;

  const job: Job = {
    id: `workday:${site.tenant}:${reqId ?? p.externalPath}`,
    ats: "workday",
    company: site.tenant,
    companySlug: site.tenant,
    companyName: companyName(site.tenant),
    careerSite: site.site,
    title: title,
    location,
    additionalLocations: additional,
    country: d?.country?.descriptor ?? null,
    remote,
    remoteEligible: remote,
    workplaceType: workplace,
    department: category,
    // startDate is the posting's own date; only the detail call returns it.
    postedAt: d?.startDate ?? parsePostedOn(postedOnText ?? undefined, now),
    postedOnText,
    url: d?.externalUrl ?? `${publicBase(site)}${p.externalPath}`,
    employmentType: d?.timeType ?? null,
    jobReqId: reqId,
    ...salaryFields(null),
  };
  if (d) {
    job.description = toText(d.jobDescription);
    Object.assign(job, salaryFields(extractSalary(job.description, job.country)));
  }
  return job;
}

/** Salary fields from an extraction result (all null when there is none). */
export function salaryFields(s: Salary | null) {
  return {
    salaryMin: s?.min ?? null,
    salaryMax: s?.max ?? null,
    salaryCurrency: s?.currency ?? null,
    salaryPeriod: s?.period ?? null,
    salaryAnnualMin: s?.annualMin ?? null,
    salaryAnnualMax: s?.annualMax ?? null,
    salaryText: s?.text ?? null,
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
