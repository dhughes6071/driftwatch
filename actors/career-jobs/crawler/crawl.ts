/**
 * Daily crawl -- runs on the Mac mini, not on Apify, so it costs nothing.
 *
 *   node --experimental-strip-types actors/career-jobs/crawler/crawl.ts
 *
 * Walks every company in both registries, records what is open today in a
 * local SQLite database, and fetches Workday descriptions only for roles it
 * has not seen before (the expensive part: one request per job). The first
 * run backfills ~700k descriptions and takes hours; later runs only fetch
 * the day's new roles.
 *
 * Safe to interrupt: every job is written as soon as it is fetched, and a
 * re-run skips what is already stored.
 *
 * Politeness: at most WORKDAY_SITES sites at once, a few requests each --
 * spread across ~1,800 companies' own hosts, no host sees more than a trickle.
 * Workday requests are also paced to WORKDAY_RATE a second in total, under
 * the Cloudflare limit that answers faster crawling with 429 (workday.ts).
 */
import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchCompany, type Ats, type Job as AtsJob } from "../../../src/jobs/ats.ts";
import { getJsonStrict, greenhousePacer, HttpError } from "../../../src/jobs/strict-fetch.ts";
import { WorkdayClient, httpsFetch, companyName as workdayName, normalize, postingTitle, type Site } from "../../workday-jobs/src/workday.ts";
import { salaryFields, type IndexJob, type Source } from "../src/format.ts";
import { fromStructuredPay } from "../src/salary.ts";
import * as Oracle from "../sources/oracle.ts";
import * as SmartR from "../sources/smartrecruiters.ts";
import { SMALL_SOURCES, smallJobId } from "../sources/small.ts";
import { CompanyRuns, companyRunsSchema, describeError, purgeClosed } from "./company-runs.ts";
import { archiveClosedHospitalRoles, recordHealthDay } from "./health-history.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
export const DB_PATH = process.env.CAREER_INDEX_DB ?? resolve(ROOT, "data/career-index.db");

const WORKDAY_SITES = Number(process.env.WORKDAY_SITES ?? 12);
const PER_SITE = Number(process.env.PER_SITE ?? 3);
/** Workday requests per second, all sites together: Cloudflare 429s above ~12 (workday.ts). */
const WORKDAY_RATE = Number(process.env.WORKDAY_RATE ?? 11);
const ATS_CONCURRENCY = 8;
/** For trial runs: only the first N companies / career sites. */
const LIMIT = process.env.CRAWL_LIMIT ? Number(process.env.CRAWL_LIMIT) : Infinity;
/** Catch-up runs for newly added systems: CRAWL_ONLY=workable,jobvite. Others keep last night's rows (purge is 3 days). */
const ONLY = process.env.CRAWL_ONLY ? new Set(process.env.CRAWL_ONLY.split(",").map((s) => s.trim())) : null;
/**
 * Systems the nightly run skips and source-drops.ts doesn't alert on. Their registry files stay, and their
 * roles leave the published index within 7 days (company-runs.ts). CRAWL_ONLY still reaches them.
 *   rippling: since 18 Dec 2026 ats.rippling.com answers with a bot check. We don't work around those.
 */
export const PAUSED: ReadonlySet<string> = new Set(["rippling"]);
export const isWanted = (system: string, only: ReadonlySet<string> | null) => (only ? only.has(system) : !PAUSED.has(system));
const wanted = (system: string) => isWanted(system, ONLY);

// ------------------------------------------------------------------ database

export function openDb(path = DB_PATH) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id          TEXT PRIMARY KEY,
      ats         TEXT NOT NULL,
      company     TEXT NOT NULL,
      posted_at   TEXT,
      light       TEXT NOT NULL,   -- IndexJob as JSON (without d)
      description TEXT,
      first_seen  TEXT NOT NULL,
      last_seen   TEXT NOT NULL,
      chunk       TEXT             -- description chunk key once published
    );
    CREATE INDEX IF NOT EXISTS jobs_last_seen ON jobs(last_seen);
    CREATE INDEX IF NOT EXISTS jobs_chunk ON jobs(chunk);
    CREATE TABLE IF NOT EXISTS company_names (
      ats TEXT NOT NULL, company TEXT NOT NULL, name TEXT, fetched_at TEXT NOT NULL,
      PRIMARY KEY (ats, company)
    );
    CREATE TABLE IF NOT EXISTS runs (
      started_at TEXT PRIMARY KEY, finished_at TEXT, stats TEXT
    );
  `);
  companyRunsSchema(db);
  return db;
}

/**
 * Refresh a role seen before: (last_seen, light, posted_at, id). The light
 * row is rebuilt from today's fetch, which stamps firstSeenAt with today, so
 * firstSeenAt is put back from first_seen -- otherwise every re-seen role
 * would look new to "seenAfter" searches.
 */
export function prepareTouch(db: Database.Database) {
  return db.prepare(
    "UPDATE jobs SET last_seen = ?, light = json_set(?, '$.firstSeenAt', first_seen), posted_at = ? WHERE id = ?",
  );
}

/** Any parseable date -> UTC ISO, so string order is time order. */
export function isoOrNull(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

// ------------------------------------------------------------------ run

if (import.meta.url === `file://${process.argv[1]}`) {
  await crawl();
}

export async function crawl() {
  const db = openDb();
  const startedAt = new Date().toISOString();
  db.prepare("INSERT INTO runs (started_at) VALUES (?)").run(startedAt);

  const exists = db.prepare("SELECT 1 FROM jobs WHERE id = ?");
  const touch = prepareTouch(db);
  const getLight = db.prepare("SELECT light FROM jobs WHERE id = ?");
  const insert = db.prepare(
    `INSERT INTO jobs (id, ats, company, posted_at, light, description, first_seen, last_seen)
     VALUES (@id, @ats, @company, @posted_at, @light, @description, @now, @now)`,
  );
  const stats = {
    atsCompanies: 0, atsJobs: 0, workdaySites: 0, workdayJobs: 0,
    oracleSites: 0, oracleJobs: 0, srCompanies: 0, srJobs: 0,
    newJobs: 0, detailFetches: 0, errors: 0,
    // Postings Workday served with no title in either the list row or the
    // detail call. Counted rather than silently dropped, so a spike is
    // visible in the nightly log instead of looking like missing coverage.
    untitled: 0,
  };
  const touchOnly = db.prepare("UPDATE jobs SET last_seen = ? WHERE id = ?");
  // Whether each company's whole list loaded: a role missing from a list that
  // did not fully load is not closed (see company-runs.ts).
  const loaded = new CompanyRuns();

  const getDesc = db.prepare("SELECT description FROM jobs WHERE id = ?");
  const setDesc = db.prepare("UPDATE jobs SET description = ?, chunk = NULL WHERE id = ?");
  /**
   * Greenhouse/Ashby/Lever return the full description in every list call, so
   * keep it current -- the 8,000-char cap (was 4,000) recovers pay ranges that
   * sat past the old cut. A changed description is re-chunked at publish.
   */
  const refreshDescription = (id: string, description: string | null) => {
    if (!description) return;
    const prev = getDesc.get(id) as { description: string | null } | undefined;
    if (prev && prev.description !== description) setDesc.run(description, id);
  };

  const save = (job: IndexJob, description: string | null) => {
    const light = JSON.stringify(job);
    if (exists.get(job.id)) {
      touch.run(startedAt, light, job.postedAt, job.id);
    } else {
      insert.run({ id: job.id, ats: job.ats, company: job.company, posted_at: job.postedAt, light, description, now: startedAt });
      stats.newJobs++;
    }
  };

  // ---------------------------------------------------------- Greenhouse / Ashby / Lever
  const companies = (JSON.parse(readFileSync(resolve(ROOT, "src/jobs/companies.json"), "utf8")) as Array<{ ats: Ats; slug: string }>)
    .filter((c) => wanted(c.ats))
    .slice(0, LIMIT);
  const names = await greenhouseNames(db, companies);
  log(`ATS: ${companies.length} companies`);
  await pool(companies, ATS_CONCURRENCY, async ({ ats, slug }) => {
    try {
      // strict: a board that does not answer throws, rather than reading as "no roles".
      const jobs = await fetchCompany(ats, slug, undefined, true);
      stats.atsCompanies++;
      for (const j of jobs) {
        stats.atsJobs++;
        save(fromAtsJob(j, names.get(`${ats}:${slug}`) ?? slug, startedAt), j.description || null);
        refreshDescription(j.id, j.description || null);
      }
      loaded.mark(ats, slug, true);
    } catch (err) {
      stats.errors++;
      loaded.mark(ats, slug, false, err);
    }
    if (stats.atsCompanies % 500 === 0) log(`  ATS ${stats.atsCompanies}/${companies.length}, ${stats.atsJobs} jobs`);
  });
  if (greenhousePacer.refused) log(`  Greenhouse refused ${greenhousePacer.refused} requests (429)`);

  // ---------------------------------------------------------- Workday
  const sites = JSON.parse(
    readFileSync(resolve(ROOT, "actors/workday-jobs/src/sites.json"), "utf8"),
  ) as Array<Site & { jobCount: number }>;
  if (!wanted("workday")) sites.length = 0;
  // Trial runs take the smallest sites (the list is sorted biggest first).
  if (Number.isFinite(LIMIT)) sites.splice(0, Math.max(0, sites.length - LIMIT));
  log(`Workday: ${sites.length} career sites`);
  const client = new WorkdayClient(httpsFetch, 30_000, { ratePerSecond: WORKDAY_RATE });

  const workdayStarted = Date.now();
  await pool(sites, WORKDAY_SITES, async (s) => {
    const site: Site = { host: s.host, tenant: s.tenant, site: s.site };
    let pageFailed = false;
    try {
      const fresh: Array<{ id: string; posting: Parameters<typeof normalize>[1]; category: string | null }> = [];
      await client.collect(site, {
        concurrency: PER_SITE,
        onPageFailed: () => void (pageFailed = true),
        onPosting: (posting, category) => {
          stats.workdayJobs++;
          /*
           * A throw in here escapes collect() and aborts the rest of this
           * tenant's pages -- on 2026-11-25 that silently cost maersk 75 of
           * its 2,372 roles and rrhs 703 of 2,170, across 76 tenants. Workday
           * omits the title on some postings, so resolve it defensively and
           * skip the posting rather than losing everything after it.
           */
          const listTitle = postingTitle(null, posting);
          const id = `workday:${site.tenant}:${posting.externalPath}`;
          const prev = getLight.get(id) as { light: string } | undefined;
          if (prev) {
            // Seen before: refresh from the list row, keep the stored description.
            if (!listTitle) {
              stats.untitled++;
              return; // keep what we already stored; do not blank the title
            }
            const job = JSON.parse(prev.light) as IndexJob;
            job.title = listTitle;
            touch.run(startedAt, JSON.stringify(job), job.postedAt, id);
          } else {
            fresh.push({ id, posting, category });
          }
        },
      });
      // New roles: one detail call each for description, exact date and all locations.
      await pool(fresh, PER_SITE, async ({ id, posting, category }) => {
        const d = await client.detail(site, posting.externalPath);
        stats.detailFetches++;
        const w = normalize(site, posting, category, d);
        // The detail call can supply a title the list row lacked; if neither
        // has one the role is unusable, so drop it and count it.
        if (!w.title) {
          stats.untitled++;
          return;
        }
        save(
          {
            id,
            ats: "workday",
            company: site.tenant,
            companyName: workdayName(site.tenant),
            title: w.title,
            location: w.location,
            additionalLocations: w.additionalLocations,
            country: w.country,
            remote: w.remote,
            remoteEligible: w.remoteEligible,
            workplaceType: w.workplaceType,
            department: w.department,
            postedAt: isoOrNull(w.postedAt),
            firstSeenAt: startedAt,
            url: w.url,
            employmentType: w.employmentType,
            d: null,
          },
          w.description || null,
        );
      });
      stats.workdaySites++;
      if (pageFailed) stats.errors++;
      loaded.mark("workday", site.tenant, !pageFailed, pageFailed ? "a page did not load after retries" : undefined);
    } catch (err) {
      stats.errors++;
      loaded.mark("workday", site.tenant, false, err);
    }
    if (stats.workdaySites % 200 === 0) {
      log(`  Workday ${stats.workdaySites}/${sites.length} sites, ${stats.workdayJobs} jobs, ${stats.newJobs} new`);
    }
  });
  const wc = client.counts;
  log(
    `Workday done in ${Math.round((Date.now() - workdayStarted) / 60_000)} min: ${wc.requests} requests, ` +
      `${wc.limited} rate-limited (429), ${wc.failed} still failing after retries`,
  );

  // ---------------------------------------------------------- Oracle Recruiting Cloud
  // Same shape as Workday: list everything, fetch a detail only for new roles.
  const oracleSites = wanted("oracle") ? readRegistry<Oracle.OracleSite>("actors/career-jobs/sources/oracle-sites.json") : [];
  log(`Oracle: ${oracleSites.length} career sites`);
  await pool(oracleSites, 6, async (site) => {
    // One bad site or posting must never stop the run (a null title did, 27 Sep).
    const company = Oracle.tenantOf(site);
    try {
      const postings = await Oracle.listAll(site);
      loaded.mark("oracle", company, !!postings, postings ? undefined : "no answer after retries");
      if (!postings) return void stats.errors++;
      stats.oracleSites++;
      const fresh = postings.filter((p) => {
        stats.oracleJobs++;
        const id = Oracle.jobId(site, p);
        if (exists.get(id)) return void touchOnly.run(startedAt, id), false;
        return true;
      });
      await pool(fresh, PER_SITE, async (p) => {
        if (!p.Title?.trim()) return;
        try {
          const d = await Oracle.detail(site, p.Id);
          stats.detailFetches++;
          const { job, description } = Oracle.toIndexJob(site, p, d, startedAt);
          save(job, description);
        } catch {
          stats.errors++;
        }
      });
    } catch (err) {
      stats.errors++;
      loaded.mark("oracle", company, false, err);
    }
  });

  // ---------------------------------------------------------- SmartRecruiters
  const srCompanies = wanted("smartrecruiters") ? readRegistry<{ id: string }>("actors/career-jobs/sources/smartrecruiters.json") : [];
  log(`SmartRecruiters: ${srCompanies.length} companies`);
  await pool(srCompanies, 6, async ({ id: company }) => {
    try {
      const postings = await SmartR.listAll(company);
      loaded.mark("smartrecruiters", company.toLowerCase(), !!postings, postings ? undefined : "no answer after retries");
      if (!postings) return void stats.errors++;
      stats.srCompanies++;
      const fresh = postings.filter((p) => {
        stats.srJobs++;
        const id = SmartR.jobId(company, p);
        if (exists.get(id)) return void touchOnly.run(startedAt, id), false;
        return true;
      });
      await pool(fresh, PER_SITE, async (p) => {
        if (!p.name?.trim()) return;
        try {
          const d = await SmartR.detail(company, p.id);
          stats.detailFetches++;
          const { job, description } = SmartR.toIndexJob(company, p, d, startedAt);
          save(job, description);
        } catch {
          stats.errors++;
        }
      });
    } catch (err) {
      stats.errors++;
      loaded.mark("smartrecruiters", company.toLowerCase(), false, err);
    }
  });

  // ---------------------------------------------------------- small-company systems
  // BambooHR, Breezy, Personio, Rippling, Teamtailor, Recruitee: one loop, one
  // registry each. `build` (which may fetch a detail) runs only for new roles.
  const small: Record<string, { companies: number; jobs: number }> = {};
  for (const src of SMALL_SOURCES) {
    if (!wanted(src.ats)) {
      if (!ONLY) log(`${src.ats}: paused, skipped`);
      continue;
    }
    const companies = readRegistry<{ id: string; name: string }>(`actors/career-jobs/sources/${src.registry ?? src.ats}.json`);
    if (!companies.length) continue;
    small[src.ats] ??= { companies: 0, jobs: 0 }; // iCIMS has two adapters: add them up, don't start over
    log(`${src.ats}: ${companies.length} companies`);
    await pool(companies, 8, async ({ id: co, name }) => {
      const company = (src.companyKey?.(co) ?? co).toLowerCase();
      try {
        const rows = await src.list(co);
        loaded.mark(src.ats, company, !!rows, rows ? undefined : "no answer after retries");
        if (!rows) return void stats.errors++;
        small[src.ats].companies++;
        const fresh = rows.filter((p) => {
          small[src.ats].jobs++;
          const id = smallJobId(src, co, p);
          if (exists.get(id)) return void touchOnly.run(startedAt, id), false;
          return true;
        });
        await pool(fresh, PER_SITE, async (p) => {
          try {
            const built = await src.build(co, name, p, startedAt);
            stats.detailFetches++;
            if (built) save(built.job, built.description);
          } catch {
            stats.errors++;
          }
        });
      } catch (err) {
        stats.errors++;
        loaded.mark(src.ats, company, false, err);
      }
    });
  }

  // One company_runs row per company: did it load, and how many roles opened / closed.
  const results = loaded.finish(db, startedAt);
  const failed = results.filter((r) => !r.ok);
  const companyStats = {
    ok: results.length - failed.length,
    failed: failed.length,
    rolesKept: failed.reduce((n, r) => n + Math.max(0, r.expected - r.open), 0),
    drops: failed.filter((r) => r.note === "drop").length,
    dropsAccepted: results.filter((r) => r.note === "drop accepted").length,
  };
  for (const r of failed.sort((a, b) => b.expected - a.expected).slice(0, 15)) {
    log(`  not loaded (${r.note}): ${r.ats}:${r.company} -- ${r.open} of ${r.expected} roles seen; the rest kept${r.error ? ` [${r.error}]` : ""}`);
  }
  // Why companies failed, most common first, so a bad night explains itself.
  const reasons = new Map<string, number>();
  for (const r of failed) if (r.error) reasons.set(`${r.ats}: ${r.error}`, (reasons.get(`${r.ats}: ${r.error}`) ?? 0) + 1);
  for (const [why, n] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 10)) log(`  failure reason x${n}: ${why}`);

  // Roles gone for 3+ days are closed -- but only at companies whose list
  // loaded; a failing company keeps its roles (company-runs.ts).
  // Hospital roles are copied to health_closed first (Stage 2 history, health-history.ts).
  const purgeAt = new Date().toISOString();
  const health: Record<string, unknown> = {};
  const purged = purgeClosed(db, purgeAt, (where, params) => {
    try {
      health.archived = archiveClosedHospitalRoles(db, where, params, purgeAt);
    } catch (err) {
      health.archiveError = describeError(err); // history is a bonus; it must never stop the purge
    }
  });
  try {
    Object.assign(health, recordHealthDay(db, startedAt));
  } catch (err) {
    health.dayError = describeError(err);
  }
  log(`hospital history: ${JSON.stringify(health)}`);

  db.prepare("UPDATE runs SET finished_at = ?, stats = ? WHERE started_at = ?").run(
    new Date().toISOString(),
    // `only` and `limit` let source-drops.ts tell a full nightly run from a catch-up or trial run.
    JSON.stringify({ ...stats, workdayHttp: client.counts, small, companies: companyStats, purged, health, only: ONLY ? [...ONLY] : null, limit: Number.isFinite(LIMIT) ? LIMIT : null }),
    startedAt,
  );
  log(`Done: ${JSON.stringify({ ...stats, small, companies: companyStats, purged })}`);
  db.close();
}

// ------------------------------------------------------------------ helpers

/** A registry file, or [] if it has not been built yet. Trial runs take the smallest entries. */
function readRegistry<T>(rel: string): T[] {
  const path = resolve(ROOT, rel);
  let rows: T[] = [];
  try {
    rows = JSON.parse(readFileSync(path, "utf8")) as T[];
  } catch {
    return [];
  }
  return Number.isFinite(LIMIT) ? rows.slice(-LIMIT) : rows;
}

function fromAtsJob(j: AtsJob, companyName: string, now: string): IndexJob {
  return {
    id: j.id,
    ats: j.ats as Source,
    company: j.companySlug,
    companyName,
    title: j.title,
    location: j.location,
    additionalLocations: [],
    country: null,
    remote: j.remote,
    remoteEligible: j.remoteEligible,
    workplaceType: null,
    department: j.department,
    postedAt: isoOrNull(j.postedAt),
    firstSeenAt: now,
    url: j.url,
    employmentType: j.employmentType,
    d: null,
    // Ashby publishes pay as data; everything else is read from the text at publish.
    ...salaryFields(fromStructuredPay(j.compensation)),
  };
}

/**
 * Greenhouse publishes each board's display name ("Stripe") at
 * /v1/boards/{slug}. Ashby and Lever publish none, so those keep the slug.
 * Fetched once and cached for 30 days; a missing name is asked for again after 3.
 * Only a real answer is cached: on 27 Nov 2026 1,155 of 2,114 lookups were
 * refused (429) and saved as "no name", which showed the slug for a month.
 */
export async function greenhouseNames(
  db: Database.Database,
  companies: Array<{ ats: Ats; slug: string }>,
  getName: (slug: string) => Promise<string | null> = greenhouseName,
) {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const [nameStale, missingStale] = [daysAgo(30), daysAgo(3)];
  const names = new Map<string, string>();
  const fresh = new Set<string>();
  for (const r of db.prepare("SELECT ats, company, name, fetched_at FROM company_names").all() as Array<{
    ats: string;
    company: string;
    name: string | null;
    fetched_at: string;
  }>) {
    const key = `${r.ats}:${r.company}`;
    names.set(key, r.name ?? r.company); // an old name still beats the slug if the refresh fails
    if (r.fetched_at > (r.name ? nameStale : missingStale)) fresh.add(key);
  }
  const todo = companies.filter((c) => c.ats === "greenhouse" && !fresh.has(`greenhouse:${c.slug}`));
  if (todo.length) log(`Fetching ${todo.length} Greenhouse board names (cached afterwards)`);
  const put = db.prepare("INSERT OR REPLACE INTO company_names (ats, company, name, fetched_at) VALUES (?, ?, ?, ?)");
  let failed = 0;
  await pool(todo, ATS_CONCURRENCY, async ({ slug }) => {
    try {
      const name = await getName(slug);
      put.run("greenhouse", slug, name, new Date().toISOString());
      names.set(`greenhouse:${slug}`, name ?? slug);
    } catch {
      failed++; // not cached, so the next crawl asks again
    }
  });
  if (failed) log(`  ${failed} board names did not load; trying again next crawl`);
  return names;
}

/** A board's display name; null if it has none or the board is gone. Throws if Greenhouse did not answer. */
async function greenhouseName(slug: string): Promise<string | null> {
  try {
    const r = await getJsonStrict<{ name?: string }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}`, {
      userAgent: "career-jobs-index/0.1 (+public career-site listings)",
      pacer: greenhousePacer,
    });
    return r.name?.trim() || null;
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null;
    throw err;
  }
}

export async function pool<T>(items: T[], width: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

function log(msg: string) {
  console.log(`${new Date().toISOString().slice(11, 19)} ${msg}`);
}
