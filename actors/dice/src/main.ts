/**
 * Apify Actor entry point -- "Dice Jobs Scraper".
 *
 * Tech jobs from Dice.com by keywords, location and Dice's own filters (posted
 * date, employment type, remote / hybrid / on-site, employer type, easy
 * apply), or from Dice search links and job links. Each job comes with its
 * full description, skills and expiry date (job page), included in the
 * price. Datacenter IPs; bot checks are never solved, only retried.
 *
 * MONETIZATION: pay-per-event, `job` per job delivered.
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { DICE, isBlocked, isDiceSearchLink, jobGuid, parseJob, parseSearch, searchUrl, type Job, type Search } from "./dice.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["jobId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/dice-jobs-scraper";
const EVENT = "job";

interface Input {
  keywords?: string[];
  location?: string;
  radius?: number;
  postedWithinDays?: string;
  employmentTypes?: string[];
  workplaceTypes?: string[];
  employerTypes?: string[];
  easyApply?: boolean;
  startUrls?: (string | { url?: string })[];
  maxJobsPerSearch?: number;
  includeDetails?: boolean;
  maxResults?: number;
  maxConcurrency?: number;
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
  const base: Search = {
    location: input.location?.trim() || undefined,
    radius: input.radius || undefined,
    postedWithinDays: input.postedWithinDays && input.postedWithinDays !== "any" ? input.postedWithinDays : undefined,
    employmentTypes: input.employmentTypes,
    workplaceTypes: input.workplaceTypes,
    employerTypes: input.employerTypes,
    easyApply: input.easyApply,
  };
  const searches: { label: string; search: Search }[] = [];
  const jobLinks: { label: string; guid: string }[] = [];
  for (const k of input.keywords ?? []) if (k.trim()) searches.push({ label: [k.trim(), base.location].filter(Boolean).join(" in "), search: { ...base, keywords: k.trim() } });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const guid = jobGuid(raw);
    if (guid) jobLinks.push({ label: raw, guid });
    else if (isDiceSearchLink(raw)) searches.push({ label: raw, search: { url: raw } });
    else log.warning(`Not a Dice search or job link, skipped: ${raw}`);
  }
  if (!searches.length && !jobLinks.length) {
    if (!base.location && !base.postedWithinDays && !base.workplaceTypes?.length) throw new Error('Add keywords (e.g. "python developer"), a location, or Dice links.');
    searches.push({ label: base.location ?? "all jobs", search: base });
  }

  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxJobsPerSearch ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? true;
  const workers = Math.max(1, Math.min(30, Math.floor(input.maxConcurrency ?? 10)));

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const pool: Client[] = [];
  const take = () => pool.pop() ?? (() => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, maxAttempts: 7, timeoutMs: 30_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  })();
  async function page<T>(url: string, parse: (h: string) => T | null, what: string): Promise<T | null> {
    const c = take();
    try {
      return await c.fetch(url, {}, (status, body) => {
        if (status === 404 || status === 410) return { gone: "not found" };
        if (isBlocked(status, body)) return { retry: `bot check on ${what}` };
        const v = parse(body);
        return v ? { ok: v } : { retry: `no ${what} data` };
      });
    } finally {
      pool.push(c);
    }
  }

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, detailFailures = 0, reserved = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  function reserve(n: number): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) - reserved;
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k > 0) {
      delivered += k;
      reserved += k;
    }
    return k;
  }

  // Job pages, `workers` at a time.
  let active = 0;
  const waiting: (() => void)[] = [];
  async function jobPage(guid: string) {
    if (active >= workers) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await page(`${DICE}/job-detail/${guid}`, parseJob, "job page");
    } catch (err) {
      return { error: err instanceof Blocked ? "Dice kept showing a bot check" : err instanceof Error ? err.message : String(err) };
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  const seen = new Set<string>();
  const now = () => new Date().toISOString();
  async function deliver(jobs: (Job | { jobId: string; url: string })[], label: string, got: { n: number }) {
    const fresh = jobs.filter((j) => !seen.has(j.jobId) && (seen.add(j.jobId), true)).slice(0, Math.max(0, perSearch - got.n));
    const k = reserve(fresh.length);
    if (!k) return;
    got.n += k;
    const rows = await Promise.all(
      fresh.slice(0, k).map(async (j) => {
        if (!details) return { ...j, searchQuery: label, scrapedAt: now() };
        const d = await jobPage(j.jobId);
        if (d && !("error" in d)) {
          const { jobId, title, ...extra } = d;
          return { ...j, title: (j as Job).title ?? title, ...extra, searchQuery: label, detailsError: null, scrapedAt: now() };
        }
        detailFailures++;
        return { ...j, searchQuery: label, detailsError: d ? d.error : "job no longer listed", scrapedAt: now() };
      }),
    );
    const res = await Actor.pushData(rows, EVENT);
    reserved -= k;
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  const summary: Record<string, unknown>[] = [];
  async function runSearch(s: { label: string; search: Search }) {
    const got = { n: 0 };
    let pages = 0, total: number | null = null, pageCount = 1;
    for (let p = 1; p <= pageCount && got.n < perSearch && !done(); p++) {
      let r;
      try {
        r = await page(searchUrl(s.search, p), parseSearch, "search");
      } catch (err) {
        log.warning(`"${s.label}" page ${p}: ${err instanceof Error ? err.message : err}`);
        break;
      }
      if (!r || !r.jobs.length) break;
      pages++;
      total ??= r.total;
      pageCount = r.pageCount ?? p;
      await deliver(r.jobs, s.label, got);
    }
    summary.push({ source: s.label, jobs: got.n, diceTotal: total, pages });
    log.info(`"${s.label}": ${got.n} jobs from ${pages} pages (Dice shows ${total ?? "?"}).`);
    await Actor.setStatusMessage(`${delivered} jobs so far.`);
  }

  const queue = [...searches];
  await Promise.all([
    deliver(jobLinks.map((l) => ({ jobId: l.guid, url: `${DICE}/job-detail/${l.guid}` })), "job links", { n: 0 }),
    ...Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) await runSearch(s);
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", { jobs: delivered, jobPagesFailed: detailFailures, searches: summary, requests, ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), stoppedBecause, finishedAt: now() });
  log.info(`Done. ${delivered} jobs (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && searches.length && summary.every((s) => !s.pages)) throw new Error("No jobs could be collected from Dice. Try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} jobs. ${REVIEW_ASK}` : "No jobs found.");
}
