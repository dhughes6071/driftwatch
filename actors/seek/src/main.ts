/**
 * Apify Actor entry point -- "SEEK Jobs Scraper".
 *
 * Job ads from SEEK Australia and New Zealand for keywords, a SEEK search
 * link, or just filters (location, classification, work type, remote,
 * salary, date). Every job comes with its full description, salary, expiry,
 * verified advertiser, screening questions and company profile. Searches past
 * SEEK's ~550-result cap are split by classification, work type and state.
 *
 * MONETIZATION: pay-per-event, `job` per job row (full details included).
 */
import { Actor, log } from "apify";
import { Client } from "./client.ts";
import { ARRANGEMENTS, AU_STATES, CLASSIFICATIONS, WORK_TYPES, classificationId, fromSearchLink, graphqlRequest, parseDetails, parseSearch, searchUrl, SITES, type Country, type Filters, type SearchJob } from "./seek.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["id"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/seek-jobs-scraper";
const EVENT = "job";
const CAP = 550; // SEEK returns about 550 jobs per search (5-6 pages of 100).
const PAGE = 100;
const SEARCH_WORKERS = 2;
const LANES = 4;
const DETAIL_WORKERS = 15;

interface Input {
  keywords?: string[];
  startUrls?: (string | { url?: string })[];
  country?: Country;
  location?: string;
  classification?: string;
  workType?: string;
  workArrangement?: string;
  postedWithinDays?: string | number;
  salaryMin?: number;
  salaryMax?: number;
  salaryType?: string;
  sortBy?: "relevance" | "date";
  maxJobsPerSearch?: number;
  includeDetails?: boolean;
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
  const country: Country = input.country === "NZ" ? "NZ" : "AU";
  const cls = input.classification && input.classification !== "any" ? classificationId(input.classification) : undefined;
  if (input.classification && input.classification !== "any" && !cls) throw new Error(`Unknown classification "${input.classification}". Use a name like "Healthcare & Medical".`);
  const days = Number(input.postedWithinDays ?? 0) || undefined;
  const base: Filters = {
    where: input.location?.trim() || undefined,
    classification: cls,
    workType: input.workType && input.workType !== "any" ? WORK_TYPES[input.workType] ?? input.workType : undefined,
    workArrangement: input.workArrangement && input.workArrangement !== "any" ? ARRANGEMENTS[input.workArrangement] ?? input.workArrangement : undefined,
    dateRange: days,
    salaryMin: input.salaryMin || undefined,
    salaryMax: input.salaryMax || undefined,
    salaryType: input.salaryType === "hourly" ? "hourly" : "annual",
    sortBy: input.sortBy === "date" ? "date" : "relevance",
  };
  const searches: { label: string; country: Country; filters: Filters }[] = [];
  for (const k of input.keywords ?? []) if (k.trim()) searches.push({ label: k.trim(), country, filters: { ...base, keywords: k.trim() } });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const p = fromSearchLink(raw);
    if (!p) log.warning(`Not a SEEK search link, skipped: ${raw}`);
    else searches.push({ label: raw, country: p.country, filters: { sortBy: base.sortBy, ...p.filters } });
  }
  // No keywords or links: one search with just the filters (for example a whole classification).
  if (!searches.length) {
    if (!base.where && !base.classification && !base.workType && !base.workArrangement && !base.dateRange && !base.salaryMin && !base.salaryMax)
      throw new Error("Add keywords (e.g. registered nurse), a SEEK search link, or at least one filter such as a classification or location.");
    searches.push({ label: [base.classification ? CLASSIFICATIONS[base.classification] : "", base.where ?? SITES[country].all].filter(Boolean).join(" in "), country, filters: base });
  }
  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxJobsPerSearch ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? true;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const getSearch = (c: Client, ctry: Country, url: string) =>
    c.fetch(url, { headers: { accept: "application/json" } }, (s, b) => {
      if (s !== 200) return { retry: `HTTP ${s}` };
      try {
        const p = parseSearch(JSON.parse(b), ctry);
        return p ? { ok: p } : { retry: "no jobs data" };
      } catch {
        return { retry: "not JSON (bot check?)" };
      }
    });
  const getDetails = (c: Client, ctry: Country, id: string) => {
    const r = graphqlRequest(ctry, id);
    return c.fetch(r.url, { body: r.body, headers: r.headers }, (s, b) => {
      if (s !== 200) return { retry: `HTTP ${s}` };
      try {
        const j = JSON.parse(b);
        if (j?.data?.jobDetails === null) return { gone: "job not found" };
        const d = parseDetails(j);
        return d ? { ok: d } : { retry: j?.errors?.[0]?.message ?? "no details" };
      } catch {
        return { retry: "not JSON" };
      }
    });
  };

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, detailsMissing = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  function reserve(n: number): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT);
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k <= 0) return 0;
    delivered += k;
    return k;
  }

  // Job details, fetched by a pool shared by all searches.
  const pool = Array.from({ length: DETAIL_WORKERS }, newClient);
  const waiters: ((c: Client) => void)[] = [];
  const take = () => (pool.length ? Promise.resolve(pool.pop()!) : new Promise<Client>((r) => waiters.push(r)));
  const give = (c: Client) => (waiters.length ? waiters.shift()!(c) : pool.push(c));
  async function withDetails(ctry: Country, rows: Record<string, unknown>[]) {
    return Promise.all(
      rows.map(async (row) => {
        const c = await take();
        try {
          // Under load SEEK sometimes answers "no such job" for live jobs: try again on a new IP.
          let d = await getDetails(c, ctry, String(row.id));
          for (let a = 0; !d && a < 2; a++) {
            c.rotate();
            await new Promise((r) => setTimeout(r, 400 * (a + 1)));
            d = await getDetails(c, ctry, String(row.id));
          }
          if (!d) {
            detailsMissing++;
            return { ...row, detailsError: "job no longer available" };
          }
          return { ...row, ...d };
        } catch (err) {
          detailsMissing++;
          c.rotate();
          return { ...row, detailsError: err instanceof Error ? err.message : String(err) };
        } finally {
          give(c);
        }
      }),
    );
  }

  const seen = new Set<string>();
  const summary: Record<string, unknown>[] = [];

  async function deliver(jobs: SearchJob[], s: { label: string; country: Country }, got: { n: number }) {
    const ids = new Set<string>();
    // SEEK sometimes lists the same job twice on a page.
    const fresh = jobs.filter((j) => !seen.has(j.id) && !ids.has(j.id) && ids.add(j.id)).slice(0, Math.max(0, perSearch - got.n));
    const k = reserve(fresh.length);
    if (!k) return;
    got.n += k;
    for (const j of fresh.slice(0, k)) seen.add(j.id);
    let rows: Record<string, unknown>[] = fresh.slice(0, k).map((j) => ({ ...j, searchQuery: s.label, scrapedAt: new Date().toISOString() }));
    if (details) rows = await withDetails(s.country, rows);
    const res = await Actor.pushData(rows, EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  /** Finer, non-overlapping slices of a search: classification, then work type, then (Australia-wide) state. */
  function split(f: Filters, ctry: Country): Filters[] {
    if (!f.classification) return Object.keys(CLASSIFICATIONS).map((c) => ({ ...f, classification: c }));
    if (!f.workType) return Object.values(WORK_TYPES).map((w) => ({ ...f, workType: w }));
    if (ctry === "AU" && (!f.where || f.where === SITES.AU.all)) return AU_STATES.map((w) => ({ ...f, where: w }));
    return [];
  }

  async function one(c: Client, s: { label: string; country: Country; filters: Filters }) {
    const got = { n: 0 };
    let pages = 0, splits = 0, total: number | null = null;
    const slices: Filters[] = [s.filters];
    const more = () => got.n < perSearch && !done();

    async function slice(cl: Client, f: Filters) {
      const first = await getSearch(cl, s.country, searchUrl(s.country, f, 1, PAGE));
      pages++;
      if (!first) return;
      total ??= first.total;
      await deliver(first.jobs, s, got);
      // More jobs than SEEK will page through: search finer slices instead.
      if (first.total > CAP && more() && got.n + CAP < perSearch) {
        const sub = split(f, s.country);
        if (sub.length) {
          splits++;
          slices.push(...sub);
          return;
        }
      }
      for (let page = 2; page * PAGE - PAGE < Math.min(first.total, CAP + PAGE) && more(); page++) {
        const p = await getSearch(cl, s.country, searchUrl(s.country, f, page, PAGE));
        pages++;
        if (!p || !p.jobs.length) break;
        await deliver(p.jobs, s, got);
      }
    }

    const lanes = perSearch > CAP ? LANES : 1;
    let active = 0;
    await Promise.all(
      Array.from({ length: lanes }, async (_, i) => {
        const cl = i === 0 ? c : newClient();
        while (more()) {
          const f = slices.shift();
          if (!f) {
            if (!active) break;
            await new Promise((r) => setTimeout(r, 150));
            continue;
          }
          active++;
          try {
            await slice(cl, f);
          } finally {
            active--;
          }
        }
      }),
    );
    summary.push({ search: s.label, country: s.country, seekTotal: total, jobs: got.n, pages, splits });
    log.info(`${s.label}: ${got.n} jobs (SEEK shows ${total ?? "?"}) from ${pages} pages${splits ? `, ${splits} splits` : ""}.`);
  }

  const queue = [...searches];
  await Promise.all(
    Array.from({ length: Math.min(SEARCH_WORKERS, queue.length) }, async () => {
      const c = newClient();
      for (let s = queue.shift(); s; s = queue.shift()) {
        if (done()) break;
        try {
          await one(c, s);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${s.label}: ${msg}`);
          summary.push({ search: s.label, error: msg });
          c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { jobs: delivered, stoppedBecause, searches: summary, detailsMissing, requests: clients.reduce((n, c) => n + c.requests, 0), ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} jobs delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && summary.length && summary.every((s) => "error" in s)) throw new Error("No search could be read. Check the keywords and links.");
  await Actor.exit(delivered > 0 ? `${delivered} jobs delivered. ${REVIEW_ASK}` : "No jobs found. Try broader keywords or fewer filters.");
}
