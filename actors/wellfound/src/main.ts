/**
 * Apify Actor entry point -- "Wellfound Jobs Scraper".
 *
 * Startup jobs from Wellfound (formerly AngelList Talent) by role, location
 * or remote, or from Wellfound links and company pages: title, salary and
 * equity ranges, remote policy, experience, full description, and the
 * startup's size, stage and badges. Optional company details add the
 * website, LinkedIn, total raised and markets (one company page per startup,
 * which also lists all of its open jobs). Wellfound's "Security Check" page
 * is never solved: the request is repeated from another IP.
 *
 * MONETIZATION: pay-per-event.
 *   job              -- a job from a search
 *   job-with-company -- a job with its company details (instead of `job`)
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Blocked, Client } from "./client.ts";
import { classifyUrl, isBlocked, parseCompany, parseSearch, searchUrl, withPage, type Job } from "./wellfound.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["jobId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/wellfound-jobs-scraper";
const EV_JOB = "job";
const EV_FULL = "job-with-company";

interface Input {
  roles?: string[];
  locations?: string[];
  startUrls?: (string | { url?: string })[];
  jobTypes?: string[];
  remoteOnly?: boolean;
  minSalary?: number;
  postedWithinDays?: number;
  maxJobsPerSearch?: number;
  includeCompanyDetails?: boolean;
  allCompanyJobs?: boolean;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const roles = (input.roles ?? []).map((r) => r.trim()).filter(Boolean);
  const locations = (input.locations ?? []).map((l) => l.trim()).filter(Boolean);
  const searches: { label: string; url: string }[] = [];
  const companies: { label: string; url: string }[] = [];
  if (roles.length || locations.length) {
    for (const r of roles.length ? roles : [undefined]) {
      for (const l of locations.length ? locations : [undefined]) {
        searches.push({ label: [r, l].filter(Boolean).join(" in "), url: searchUrl(r, l) });
      }
    }
  }
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const t = classifyUrl(raw);
    if (!t) log.warning(`Not a Wellfound role, location or company link, skipped: ${raw}`);
    else if (t.type === "company") companies.push({ label: raw, url: t.url });
    else searches.push({ label: raw, url: t.url });
  }
  if (!searches.length && !companies.length) throw new Error('Add a role (e.g. "software engineer"), a location (e.g. "San Francisco" or "remote"), or Wellfound links.');

  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxJobsPerSearch ?? 500)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const withCompany = input.includeCompanyDetails ?? false;
  const allJobs = withCompany && (input.allCompanyJobs ?? false);
  const types = (input.jobTypes ?? []).map((t) => t.toLowerCase().replace(/_/g, "-"));
  const since = input.postedWithinDays ? Date.now() - input.postedWithinDays * 86_400_000 : 0;
  const keep = (j: Job) =>
    (!types.length || (j.jobType && types.includes(j.jobType))) &&
    (!input.remoteOnly || j.remote) &&
    (!input.minSalary || (j.salaryMax ?? j.salaryMin ?? 0) >= input.minSalary) &&
    (!since || (j.postedAt ? Date.parse(j.postedAt) >= since : true));

  // Datacenter IPs work most of the time; residential is the fallback for stubborn bot checks.
  const custom = input.proxyConfiguration as { useApifyProxy?: boolean; apifyProxyGroups?: string[]; proxyUrls?: string[] } | undefined;
  const proxy = await Actor.createProxyConfiguration((custom as any) ?? { useApifyProxy: true });
  const usesDefault = !custom || (custom.useApifyProxy !== false && !custom.proxyUrls?.length && !custom.apifyProxyGroups?.length);
  const residential = usesDefault ? await Actor.createProxyConfiguration({ groups: ["RESIDENTIAL"], countryCode: "US" }).catch(() => undefined) : undefined;
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, fallbackProxyUrl: residential ? (sid) => residential.newUrl(sid) : undefined, fallbackAfter: 5, maxAttempts: 9, timeoutMs: 40_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const getPage = <T>(c: Client, url: string, parse: (html: string) => T | null, what: string) =>
    c.fetch(url, {}, (status, body) => {
      if (status === 404) return { gone: "not found" };
      if (isBlocked(status, body)) return { retry: `security check on ${what}` };
      const v = parse(body);
      return v ? { ok: v } : { retry: `no ${what} data on the page` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, companyFailures = 0;
  const reserved: Record<string, number> = { [EV_JOB]: 0, [EV_FULL]: 0 };
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  function reserve(n: number, event: string): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event) - reserved[event];
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k > 0) {
      delivered += k;
      reserved[event] += k;
    }
    return k;
  }
  async function push(rows: Record<string, unknown>[], event: string) {
    if (!rows.length) return;
    const res = await Actor.pushData(rows, event);
    reserved[event] -= rows.length;
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  /** Push rows reserved at the details price; the ones whose details failed are charged as plain rows. */
  async function pushDetailed(rows: Record<string, unknown>[], event: string) {
    const { full, basic, free } = splitByDetails(rows);
    await push(full, event);
    reserved[event] -= basic.length + free.length;
    reserved[EV_JOB] += basic.length;
    await push(basic, EV_JOB);
    if (free.length) await Actor.pushData(free);
  }

  // Company pages: one per startup, shared by every search, a few at a time.
  let active = 0;
  const waiting: (() => void)[] = [];
  const pool: Client[] = [];
  const companyCache = new Map<string, Promise<ReturnType<typeof parseCompany> | { error: string }>>();
  function companyPage(slugOrUrl: string) {
    const url = slugOrUrl.startsWith("http") ? slugOrUrl : `https://wellfound.com/company/${slugOrUrl}/jobs`;
    if (!companyCache.has(url)) {
      companyCache.set(
        url,
        (async () => {
          if (active >= 6) await new Promise<void>((r) => waiting.push(r));
          active++;
          const c = pool.pop() ?? newClient();
          try {
            return await getPage(c, url, parseCompany, "company page");
          } catch (err) {
            return { error: err instanceof Blocked ? "Wellfound kept showing a security check; try again later" : err instanceof Error ? err.message : String(err) };
          } finally {
            pool.push(c);
            active--;
            waiting.shift()?.();
          }
        })(),
      );
    }
    return companyCache.get(url)!;
  }

  const seen = new Set<string>();
  const now = () => new Date().toISOString();

  /** Jobs to rows: plain, or with their company's details (and, if asked, the company's other jobs). */
  async function deliver(jobs: Job[], label: string, got: { n: number }) {
    const fresh = jobs.filter((j) => keep(j) && !seen.has(j.jobId) && (seen.add(j.jobId), true)).slice(0, Math.max(0, perSearch - got.n));
    if (!fresh.length) return;
    if (!withCompany) {
      const k = reserve(fresh.length, EV_JOB);
      got.n += k;
      await push(fresh.slice(0, k).map((j) => ({ ...j, searchQuery: label, scrapedAt: now() })), EV_JOB);
      return;
    }
    const bySlug = new Map<string, Job[]>();
    for (const j of fresh) bySlug.set(j.companySlug ?? j.companyId, [...(bySlug.get(j.companySlug ?? j.companyId) ?? []), j]);
    await Promise.all(
      [...bySlug.entries()].map(async ([s, list]) => {
        const p = await companyPage(s);
        let rows: Record<string, unknown>[];
        if (p && !("error" in p)) {
          const extra = allJobs ? p.jobs.filter((j) => keep(j) && !seen.has(j.jobId) && (seen.add(j.jobId), true)).map((j) => ({ ...j, matchedSearch: false })) : [];
          rows = [...list.map((j) => ({ ...j, ...p.company, matchedSearch: true })), ...extra].map((r) => ({ ...r, searchQuery: label, detailsError: null, scrapedAt: now() }));
        } else {
          companyFailures++;
          rows = list.map((j) => ({ ...j, matchedSearch: true, searchQuery: label, detailsError: p ? p.error : "company page not found", scrapedAt: now() }));
        }
        // Checked after the await: other companies may have filled the search's cap meanwhile.
        const k = reserve(Math.min(rows.length, Math.max(0, perSearch - got.n)), EV_FULL);
        got.n += k;
        await pushDetailed(rows.slice(0, k), EV_FULL);
      }),
    );
  }

  const summary: Record<string, unknown>[] = [];

  async function runSearch(s: { label: string; url: string }) {
    const c = newClient();
    const got = { n: 0 };
    let pages = 0, totalJobs: number | null = null, pageCount = 1;
    for (let page = 1; page <= pageCount && got.n < perSearch && !done(); page++) {
      let p;
      try {
        p = await getPage(c, withPage(s.url, page), parseSearch, "search");
      } catch (err) {
        log.warning(`"${s.label}" page ${page}: ${err instanceof Error ? err.message : err}`);
        break;
      }
      if (!p) {
        if (page === 1) log.warning(`"${s.label}": Wellfound has no such role or location page.`);
        break;
      }
      pages++;
      totalJobs ??= p.totalJobs;
      pageCount = p.pageCount ?? 1;
      await deliver(p.jobs, s.label, got);
    }
    summary.push({ source: s.label, jobs: got.n, wellfoundTotal: totalJobs, pages });
    log.info(`"${s.label}": ${got.n} jobs from ${pages} pages (Wellfound shows ${totalJobs ?? "?"}).`);
    await Actor.setStatusMessage(`${delivered} jobs so far.`);
  }

  async function runCompany(co: { label: string; url: string }) {
    if (done()) return;
    const p = await companyPage(co.url);
    if (!p || "error" in p) {
      log.warning(`${co.label}: ${p ? p.error : "company not found"}`);
      summary.push({ source: co.label, jobs: 0, error: p ? p.error : "not found" });
      return;
    }
    const rows = p.jobs.filter((j) => keep(j) && !seen.has(j.jobId) && (seen.add(j.jobId), true)).map((j) => ({ ...j, ...p.company, searchQuery: co.label, detailsError: null, scrapedAt: now() }));
    const k = reserve(rows.length, EV_FULL);
    await push(rows.slice(0, k), EV_FULL);
    summary.push({ source: co.label, jobs: k });
  }

  const queue = [...searches];
  await Promise.all([
    Promise.all(companies.map(runCompany)),
    ...Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) await runSearch(s);
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", {
    jobs: delivered,
    companyPages: companyCache.size,
    companyPagesFailed: companyFailures,
    searches: summary,
    requests,
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    residentialFallbacks: clients.reduce((n, c) => n + c.fallbacks, 0),
    megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10,
    stoppedBecause,
    finishedAt: now(),
  });
  log.info(`Done. ${delivered} jobs (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && summary.every((s) => !s.jobs) && (searches.length || companies.length) && requests > 0 && summary.some((s) => s.error)) throw new Error("No jobs could be collected. Wellfound may be showing security checks; try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} jobs. ${REVIEW_ASK}` : "No jobs found.");
}
