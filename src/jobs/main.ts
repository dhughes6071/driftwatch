/**
 * Apify Actor entry point -- "Company Career Site Jobs".
 *
 * Pulls open roles directly from companies' own applicant tracking systems via
 * their public JSON job-board APIs (Greenhouse, Lever, Ashby and Workday),
 * normalizes everything into one schema, and pushes results to the dataset.
 *
 * Companies the caller names are read live. A search that names none reads the
 * daily index of 1.7M jobs instead (index-source.ts), with the live scan of the
 * 3,584 built-in boards as the fallback.
 *
 * MONETIZATION: pay-per-event. We charge per job returned, and only for jobs
 * we actually deliver. Charging is checked against the caller's budget BEFORE
 * we push, so a user can never be billed past their limit.
 *
 * WHY THIS BEATS THE INCUMBENTS: they scrape HTML and sit at 3.6-4.0 stars
 * because markup changes break them. We read documented JSON APIs built for
 * syndication. Reliability is the whole pitch, so this code fails soft --
 * one unreachable company never sinks a run.
 */
import { Actor, log } from "apify";
import { REVIEW_ASK, REVIEW_URL, finishMessage, relatedTip } from "./related.ts";
import { fetchCompany, REMOTE_RE, VERIFIED_ATS, type Ats, type Job, type Prefilter } from "./ats.ts";
import { locationMatcher, matches, payMatches } from "./filters.ts";
import { loadManifest, searchIndex, type IndexRecord, type Manifest } from "./index-source.ts";
import { payFor } from "./pay.ts";
import { restartGuard } from "./resume.ts";
import { FAIR_SHARE_MAX_JOBS, FairShare } from "./fair.ts";
import { FREE_PLAN_NOTE, jobLimit } from "./plan.ts";
import { companyList, parseCompanyEntry, textList } from "./targets.ts";
import { greenhouseBudget } from "./strict-fetch.ts";
import { MONITOR_STORE, SeenJobs, monitorKey, type MonitorState } from "./monitor.ts";
import { WorkdayClient, fetchWorkdaySite, workdaySitesNamed, type Site, type WorkdayJob } from "./workday-source.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["id"]);

interface Input {
  /**
   * Explicit companies to fetch. Takes precedence over `useCuratedList`.
   * [{ slug, ats? }], plain names, or job-board links (see targets.ts).
   */
  companies?: unknown[];
  /** Search every company we know instead of naming them. */
  useCuratedList?: boolean;
  /** Cap on results. Also the main cost control for the caller. */
  maxJobs?: number;
  /** Only return roles flagged remote. */
  remoteOnly?: boolean;
  /** Case-insensitive substrings matched against the title. */
  titleKeywords?: string[];
  /** Case-insensitive substrings matched against the location. */
  locationKeywords?: string[];
  /** Only roles posted within this many days. */
  postedWithinDays?: number;
  /** Include the full job description. Off keeps datasets small and fast. */
  includeDescription?: boolean;
  /** Only roles that state pay. */
  onlyWithSalary?: boolean;
  /** Only roles whose annualised top of range reaches this, in the job's own currency. */
  minAnnualSalary?: number;
  /** Only roles paying in these currencies, e.g. ["USD"]. */
  salaryCurrencies?: string[];
  /** Return only jobs this same search has not delivered before (for scheduled runs). */
  onlyNewSinceLastRun?: boolean;
  /** Optional label, so two searches with the same filters keep separate histories. */
  monitorName?: string;
  /** Hiring systems to search, e.g. ["workday"]. Empty means all. Ignored when companies are named. */
  platforms?: string[];
  /** At most this many jobs from any one company. */
  maxJobsPerCompany?: number;
  /** Read the built-in Greenhouse / Lever / Ashby boards live instead of searching the daily index. */
  liveScan?: boolean;
}

/** Charged once per job we deliver. Must match the event configured in Apify. */
const EVENT_JOB = "job";

await Actor.init();

try {
  const input = (await Actor.getInput<Input>()) ?? {};

  const {
    useCuratedList = true,
    maxJobs: requestedMaxJobs = 1000,
    remoteOnly = false,
    postedWithinDays,
    includeDescription = true,
    onlyWithSalary = false,
    minAnnualSalary,
    onlyNewSinceLastRun = false,
    monitorName,
    maxJobsPerCompany,
    liveScan = false,
  } = input;
  // Blank / null entries dropped and single strings accepted (see targets.ts): both used to fail the run or return 0 jobs.
  const companies = companyList(input.companies);
  const titleKeywords = textList(input.titleKeywords);
  const locationKeywords = textList(input.locationKeywords);
  const salaryCurrencies = textList(input.salaryCurrencies);
  const platforms = textList(input.platforms).map((p) => p.toLowerCase());
  const rawCompanies = typeof input.companies === "string" ? 1 : Array.isArray(input.companies) ? input.companies.length : 0;
  if (rawCompanies && !companies.length) {
    log.warning(`\`companies\` has no usable entries${useCuratedList ? ", so the built-in company list is used" : ""}.`);
  }
  const { limit: maxJobs, freePlanCapped } = jobLimit(requestedMaxJobs, {
    atHome: Actor.isAtHome(),
    userIsPaying: Actor.getEnv().userIsPaying,
  });
  if (freePlanCapped) log.warning(FREE_PLAN_NOTE);
  const currencies = new Set(salaryCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean));
  const needSalary = onlyWithSalary || !!minAnnualSalary || currencies.size > 0;

  // ---------------------------------------------------------------- targets

  let targets: Target[] = [];
  const broad = !companies.length && useCuratedList;

  /** The named companies, normalised, for the "new since last run" key. */
  const companyKeys: string[] = [];
  if (companies?.length) {
    const skipped: string[] = [];
    for (const [company, entry] of companies.entries()) {
      const t = parseCompanyEntry(entry);
      if ("skip" in t) {
        skipped.push(t.skip);
        continue;
      }
      if ("sites" in t) {
        companyKeys.push(...t.sites.map((s) => `workday:${s.host}/${s.site.toLowerCase()}`));
        targets.push(...t.sites.map((site) => ({ ats: "workday" as const, site, company })));
        continue;
      }
      companyKeys.push(`${t.ats ?? "*"}:${t.slug}`);
      // A caller may name the ATS (or paste a link that does) or leave it to us to work out.
      targets.push(...(t.ats ? [{ ats: t.ats, slug: t.slug, company }] : VERIFIED_ATS.map((ats) => ({ ats, slug: t.slug, company }))));
      // A plain name ("nvidia", "Morgan Stanley") also finds the company's Workday site, if it has one.
      if (!t.ats) targets.push(...workdaySitesNamed(t.slug).map((site) => ({ ats: "workday" as const, site, company })));
    }
    if (skipped.length) {
      log.warning(
        `Skipped ${skipped.length} of ${companies.length} companies: ${skipped.slice(0, 5).join("; ")}. ` +
          `Use a name ("stripe"), a job-board link, or {"slug": "stripe", "ats": "greenhouse"}.`,
      );
    }
    log.info(`Fetching ${companies.length - skipped.length} caller-specified companies`);
  } else if (!broad) {
    throw new Error(
      "Provide `companies`, or set `useCuratedList` to true to use the built-in verified company list.",
    );
  }

  if (!broad && targets.length === 0) throw new Error("No companies to fetch.");

  // ---------------------------------------------------------------- fetch

  const cutoff = postedWithinDays ? Date.now() - postedWithinDays * 86_400_000 : null;

  // ---------------------------------------------------------------- new since last run

  const monitor = onlyNewSinceLastRun ? await Actor.openKeyValueStore(MONITOR_STORE) : null;
  const mKey = monitor
    ? monitorKey(
        {
          companies: companyKeys, useCuratedList, titleKeywords, locationKeywords, remoteOnly, postedWithinDays,
          onlyWithSalary, minAnnualSalary, salaryCurrencies, ...(broad ? { platforms, liveScan } : {}), maxJobsPerCompany,
        },
        monitorName,
      )
    : null;
  const prevState = monitor && mKey ? await monitor.getValue<MonitorState>(mKey) : null;
  const history = new SeenJobs(prevState);
  let alreadyDelivered = 0;
  let lastSave = 0;
  let manifest: Manifest | null = null;
  /** This search belongs to the index, even on a night it is down and the run falls back to live boards. */
  const onIndex = broad && !liveScan && (!prevState || prevState.source === "index");
  const saveMonitor = async (force = false) => {
    // Saved as we go (at most every 20 s) so a crash never re-charges for jobs already delivered.
    if (!monitor || !mKey || (!force && Date.now() - lastSave < 20_000)) return;
    lastSave = Date.now();
    await monitor.setValue(mKey, { ...history.toState(prevState), ...(onIndex ? { source: "index" } : {}) } satisfies MonitorState);
  };
  if (monitor) {
    log.info(
      prevState
        ? `Returning only jobs this search has not delivered in its ${prevState.runs} earlier run(s).`
        : `First run of this search (${mKey}): returning all current matches and remembering them.`,
    );
  }

  // ---------------------------------------------------------------- index or live

  /*
   * A schedule whose history began before the index keeps scanning the boards it always has.
   * Switching it would make every open job at 14,000 more companies "new" at once, and bill for them.
   */
  const oldSchedule = broad && !liveScan && !onIndex;
  if (onIndex) {
    try {
      manifest = await loadManifest(process.env.CAREER_MANIFEST_URL);
      log.info(
        `Searching ${manifest.totalJobs.toLocaleString("en-US")} open jobs from ${manifest.companies.toLocaleString("en-US")} companies ` +
          `(collected ${manifest.indexedAt.slice(0, 16).replace("T", " ")} UTC).`,
      );
    } catch (err) {
      log.warning(`The daily index is unavailable (${err instanceof Error ? err.message : String(err)}); reading the built-in company boards live instead.`);
    }
  }
  if (broad && !manifest) {
    const live = await loadCuratedTargets();
    targets = platforms.length ? live.filter((t) => platforms.includes(t.ats)) : live;
    if (!targets.length) {
      throw new Error(`The daily index is needed to search ${platforms.join(", ")} without naming companies, and it is unavailable. Try again later, or name the companies.`);
    }
    if (oldSchedule) {
      log.info(
        "This scheduled search started before the Actor could search 17,000+ companies, so it keeps reading the same 3,500+ company boards. " +
          "To search them all, give it a new `monitorName`: its first run then returns every current match, up to maxJobs.",
      );
    }
    log.info(`Fetching ${targets.length} companies from the built-in list, live`);
  }

  const seen = new Set<string>();
  const perCompany = new Map<string, number>();
  let pushed = 0;
  let companiesOk = 0;
  let companiesFailed = 0;
  let budgetReached = false;

  /** Boards fetched at once. At 5, a scan of all 3,584 companies took 328 s -- past the 300 s timeout many integrations use. */
  const CONCURRENCY = 20;
  /** Records per pushData call. One call per job took ~35 ms each, so a 125k-job run outlived the 1-hour timeout. */
  const PUSH_BATCH = 500;

  /*
   * Finish before the run's own timeout rather than being killed by it
   * (users were getting TIMED-OUT, 3-4 Oct). Workers stop taking new
   * companies at `softStop`; at `hardStop` the run delivers what it has and
   * ends even if a slow board is still downloading. The caller keeps
   * everything found and gets a SUCCEEDED run that says it stopped early.
   */
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const runMs = timeoutAt - Date.now();
  const margin = Math.min(45_000, Math.max(8_000, runMs * 0.2));
  const softStop = timeoutAt - margin;
  const hardStop = timeoutAt - margin / 2;
  let timeLimited = false;

  /*
   * Charge and push together. pushData(items, eventName) charges per item as
   * it is stored, and pushes only as many as the caller's spending limit
   * allows, so nobody is billed for a record they did not receive. If the
   * budget runs out mid-run we stop cleanly. Calls are serialised.
   */
  let pending: object[] = [];
  /**
   * Jobs accepted for delivery: pending + being pushed + pushed. maxJobs is
   * enforced on this, not on `pushed`: while a batch is being pushed it is in
   * neither `pending` nor `pushed`, and checking those let a 20,000-job run
   * deliver 32,179 (4 Oct, before charging started; caught in testing).
   */
  let accepted = 0;
  let pushing: Promise<void> = Promise.resolve();
  function flush(): Promise<void> {
    const records = pending;
    pending = [];
    pushing = pushing.then(async () => {
      for (let i = 0; i < records.length && !budgetReached; i += PUSH_BATCH) {
        const chunk = records.slice(i, i + PUSH_BATCH);
        // Counted before the push: chargedCount also counts Apify's own per-row event, so a run that
        // delivered 22 jobs reported 44 and could remember undelivered jobs as delivered (23 Dec 2026).
        const allowed = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT_JOB);
        const charge = await Actor.pushData(chunk, EVENT_JOB);
        const delivered = Math.min(chunk.length, allowed);
        if (charge?.eventChargeLimitReached) {
          budgetReached = true;
          log.info("Caller's charging limit reached -- stopping cleanly.");
        }
        pushed += delivered;
        if (monitor) {
          const at = new Date().toISOString();
          for (const r of chunk.slice(0, delivered)) history.add((r as { id: string }).id, at);
          await saveMonitor();
        }
      }
    });
    return pushing;
  }

  // The title / location / remote / date filters, applied to Greenhouse's light list before descriptions are downloaded.
  const filters = { remoteOnly, titleKeywords, locationKeywords, cutoff };
  const prefilter: Prefilter | undefined =
    remoteOnly || titleKeywords.length || locationKeywords.length || cutoff
      ? (j) => matches({ ...j, remote: REMOTE_RE.test(`${j.location ?? ""} ${j.title}`), remoteEligible: false } as Job, filters)
      : undefined;

  let stopped = false;
  const full = () => stopped || budgetReached || accepted >= maxJobs;
  let next = 0;
  let searched = 0;

  // Several named companies split the limit evenly (see fair.ts). Not for only-new runs: those must look at
  // every posting, because the first ones listed were usually delivered last time.
  const named = new Set(targets.map((t) => t.company).filter((c) => c !== undefined)).size;
  const fair = named > 1 && maxJobs <= FAIR_SHARE_MAX_JOBS && !monitor ? new FairShare<object>(maxJobs, named) : null;
  const enough = (t: Target) => full() || (fair !== null && fair.wanted(t.company ?? 0) === 0);

  /*
   * Every company gets at most COMPANY_TIMEOUT_MS. On Apify, runs with 20
   * parallel downloads sat at 0% CPU forever on a few requests whose own
   * 10 s abort never fired (4 Oct; never reproduced locally). The race below
   * guarantees progress whatever the network does, and the watchdog names
   * anything slow so it shows up in the log.
   */
  // The biggest boards (Databricks, Zscaler) need ~30 s to parse on a 1 GB run's quarter CPU, and a Greenhouse
  // board may first wait up to a minute, twice, for its rate limit (strict-fetch.ts).
  const COMPANY_TIMEOUT_MS = 180_000;
  const inflight = new Map<string, number>();
  const watchdog = setInterval(() => {
    const slow = [...inflight].filter(([, at]) => Date.now() - at > COMPANY_TIMEOUT_MS).map(([k]) => k);
    if (slow.length) log.warning(`Still waiting on ${slow.length} job board(s): ${slow.slice(0, 5).join(", ")}`);
  }, 30_000);
  watchdog.unref();
  const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
    Promise.race([
      p,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} took over ${ms / 1000} s`)), ms).unref()),
    ]);

  /** Run one job through the filters and queue it for delivery. True when it was taken. */
  function consider(job: Job | WorkdayJob, t: Target): boolean {
    if (full()) return false;

    // A slug probed across several ATSs can yield the same role twice.
    if (seen.has(job.id)) return false;
    seen.add(job.id);

    if (!matches(job, filters)) return false;

    // Pay is read from the list response (description + structured pay data), so it costs no extra request.
    // Workday's is read from the description already fetched, using the job's country.
    const pay = "pay" in job ? job.pay : payFor(job);
    if (needSalary && !payMatches(pay, minAnnualSalary, currencies)) return false;
    // Delivered by an earlier run of this search.
    if (monitor && history.has(job.id)) {
      alreadyDelivered++;
      return false;
    }
    const companyKey = `${job.ats}:${job.companySlug}`;
    if (maxJobsPerCompany && (perCompany.get(companyKey) ?? 0) >= maxJobsPerCompany) return false;

    const { compensation: _internal, pay: _pay, ...pub } = job as Job & { pay?: unknown };
    const record = includeDescription ? { ...pub, ...pay } : { ...pub, description: undefined, ...pay };
    const offer = fair ? fair.offer(t.company ?? 0, record) : "take";
    if (offer === "skip") return false;
    perCompany.set(companyKey, (perCompany.get(companyKey) ?? 0) + 1); // held jobs count too: they may be delivered at the end
    if (offer === "hold") return false;
    pending.push(record);
    accepted++;
    return true;
  }

  /** The same filters for a job from the index. It is queued later, once its description is read. */
  function considerIndexed(job: IndexRecord, firstSeenAt: string): boolean {
    const searchable = {
      ...job,
      additionalLocations: job.country ? [...job.additionalLocations, job.country] : job.additionalLocations,
      // An undated role is as new as the day the index first saw it.
      postedAt: job.postedAt ?? firstSeenAt,
    };
    if (!matches(searchable, filters)) return false;
    if (needSalary && !payMatches(job, minAnnualSalary, currencies)) return false;
    if (monitor && history.has(job.id)) {
      alreadyDelivered++;
      return false;
    }
    const companyKey = `${job.ats}:${job.companySlug}`;
    const n = perCompany.get(companyKey) ?? 0;
    if (maxJobsPerCompany && n >= maxJobsPerCompany) return false;
    perCompany.set(companyKey, n + 1);
    accepted++;
    return true;
  }

  /** Jobs the caller's spending limit still covers, so no descriptions are downloaded for jobs that can't be delivered. */
  const affordable = manifest ? Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT_JOB) : Infinity;
  let shardsRead = 0;
  async function readIndex(m: Manifest) {
    const late = () => {
      const over = Date.now() > softStop;
      if (over) timeLimited = true;
      return over || stopped || budgetReached;
    };
    // Descriptions are read after the search, so on a short time limit the search leaves them 40% of it.
    const searchUntil = includeDescription && Number.isFinite(softStop) ? Date.now() + (softStop - Date.now()) * 0.6 : softStop;
    const searchLate = () => {
      if (Date.now() > searchUntil) timeLimited = true;
      return timeLimited;
    };
    try {
      await searchIndex(m, {
        cutoff,
        platforms,
        includeDescription,
        lowMemory: (Actor.getEnv().memoryMbytes ?? Infinity) <= 512,
        titleMatches: titleKeywords.length ? locationMatcher(titleKeywords) : undefined,
        late,
        stopped: () => full() || accepted >= affordable || late() || searchLate(),
        accept: considerIndexed,
        deliver: async (records) => {
          if (stopped) return;
          for (const r of records) pending.push(r);
          if (pending.length >= PUSH_BATCH) await flush();
        },
        onShard: (read, total) => {
          shardsRead = read;
          if (read % 10 === 0) log.info(`progress: ${accepted}/${maxJobs} jobs, ${read}/${total} parts of the index searched`);
        },
      });
    } catch (err) {
      // Nothing found yet: fail, so the caller can simply retry. Otherwise keep what was found, and say so.
      if (!pushed && !pending.length) throw err;
      indexError = err instanceof Error ? err.message : String(err);
      log.warning(`The index stopped answering part-way (${indexError}); delivering the jobs found so far.`);
    }
  }
  let indexError: string | null = null;

  // One client for every Workday site, so the whole run keeps to Workday's per-IP rate limit.
  const workday = new WorkdayClient();
  const workdayFilters = { titleKeywords, locationKeywords, remoteOnly, postedWithinDays, needSalary, includeDescription };

  async function worker() {
    while (!full()) {
      if (Date.now() > softStop) {
        timeLimited = true;
        return;
      }
      const t = targets[next++];
      if (!t) return;

      if ("site" in t) {
        // No per-site timeout: a big Workday site legitimately takes minutes, every request has its
        // own 30 s timeout and retry limit, and the run's soft and hard stops end it in time.
        const key = `workday/${t.site.tenant}/${t.site.site}`;
        inflight.set(key, Date.now());
        let listed = 0;
        try {
          listed = await fetchWorkdaySite(workday, t.site, workdayFilters, {
            wanted: () => (fair ? fair.wanted(t.company ?? 0) : maxJobs - accepted),
            stopped: () => enough(t),
            deliver: (job) => consider(job, t),
            afterBatch: async () => {
              if (pending.length >= PUSH_BATCH) await flush();
            },
          });
        } catch (err) {
          log.warning(`${key} failed: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          inflight.delete(key);
        }
        searched++;
        if (listed) companiesOk++;
        else companiesFailed++;
        continue;
      }

      let jobs: Job[] = [];
      const key = `${t.ats}/${t.slug}`;
      inflight.set(key, Date.now());
      try {
        jobs = await withTimeout(fetchCompany(t.ats, t.slug, prefilter), COMPANY_TIMEOUT_MS, key);
      } catch (err) {
        // Fail soft. One bad company must never sink the run.
        log.warning(`${key} failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        inflight.delete(key);
      }
      searched++;
      if (jobs.length === 0) {
        companiesFailed++;
        continue;
      }
      companiesOk++;

      for (const job of jobs) {
        if (enough(t)) break;
        consider(job, t);
      }
      if (pending.length >= PUSH_BATCH) await flush();
      if (searched % 200 === 0) log.info(`progress: ${accepted}/${maxJobs} jobs, ${searched}/${targets.length} boards searched`);
    }
    greenhouseBudget.close(); // full: don't sit out the minute for boards nobody needs
  }

  const scan: Promise<unknown> = manifest ? readIndex(manifest) : Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const outOfTime = new Promise<"time">((res) => {
    const ms = hardStop - Date.now();
    if (Number.isFinite(ms)) setTimeout(() => res("time"), Math.max(0, ms)).unref();
  });
  if ((await Promise.race([scan, outOfTime])) === "time") timeLimited = true;
  stopped = true; // boards still downloading after a hard stop are dropped, not delivered half-way
  clearInterval(watchdog);
  if (fair) {
    const extra = fair.topUp();
    pending.push(...extra);
    accepted += extra.length;
  }
  await flush();
  if (pushed >= affordable) budgetReached = true;
  if (timeLimited) {
    log.warning(
      `Stopped early to finish inside this run's time limit: searched ` +
        (manifest ? `${shardsRead} of ${manifest.shards.length} parts of the index. ` : `${searched} of ${targets.length} company boards. `) +
        `Give the run a longer timeout to search them all.`,
    );
  }

  // Greenhouse and Workday apply filters while fetching, so with filters on, a board with no matches looks
  // exactly like a missing one: only blame the boards when nothing was filtered.
  const filtered = remoteOnly || titleKeywords.length > 0 || locationKeywords.length > 0 || !!cutoff || needSalary;
  const noBoards = companies.length > 0 && companiesOk === 0 && targets.length > 0 && !filtered;
  if (noBoards) {
    const slugs = [...new Set(targets.map((t) => ("site" in t ? t.site.tenant : t.slug)))].slice(0, 10).join(", ");
    log.warning(
      `None of these companies has a public Greenhouse, Lever, Ashby or Workday job board we could read: ${slugs}. ` +
        `Check the company's careers page and paste the job-board link instead (e.g. jobs.lever.co/{slug} or {company}.wd5.myworkdayjobs.com/{site}).`,
    );
  }

  if (manifest) companiesOk = perCompany.size;

  // Refused requests used to pass silently as "no jobs" (15-25 Dec 2026: 4 in 10 Greenhouse jobs missing from broad scans).
  const unanswered = greenhouseBudget.unanswered;
  if (unanswered) log.warning(`Greenhouse did not answer ${unanswered} request(s) in time, so some of its jobs may be missing from this run.`);

  // A run that delivers nothing says why, in the log and its status message, instead of a bare "0 jobs".
  const nothingNew = !!monitor && alreadyDelivered > 0;
  const noResults =
    pushed > 0 || budgetReached || timeLimited
      ? null
      : noBoards
        ? "0 jobs: none of the companies you named has a job board we could read. The log lists them and how to paste a job-board link instead."
        : nothingNew
          ? `0 jobs: nothing new since this search last ran (${alreadyDelivered} current matches were delivered before).`
          : "0 jobs matched your filters. Try fewer or broader title / location keywords, a longer postedWithinDays, or no salary filter" +
            (companies.length ? ", and check each company you named has a Greenhouse, Lever, Ashby or Workday job board." : ".");
  if (noResults && nothingNew) log.info(noResults);
  else if (noResults && !noBoards) log.warning(noResults); // noBoards already warned with the company list

  // ---------------------------------------------------------------- summary

  await saveMonitor(true);

  // Count this user's successful runs (kept in their own account, next to the
  // only-new-jobs memory) so the review request shows only on a few milestone runs.
  let successfulRuns = 0;
  if (pushed > 0) {
    try {
      const store = await Actor.openKeyValueStore(MONITOR_STORE);
      successfulRuns = ((await store.getValue<number>("SUCCESSFUL_RUNS")) ?? 0) + 1;
      await store.setValue("SUCCESSFUL_RUNS", successfulRuns);
    } catch (err) {
      log.debug(`Run counter unavailable: ${err instanceof Error ? err.message : err}`);
    }
  }

  const tip = relatedTip(titleKeywords, !!manifest);
  await Actor.setValue("SUMMARY", {
    jobsReturned: pushed,
    ...(monitor ? { newSinceLastRun: { monitorKey: mKey, firstRun: !prevState, alreadyDeliveredSkipped: alreadyDelivered } } : {}),
    companiesWithJobs: companiesOk,
    companiesEmptyOrUnreachable: companiesFailed,
    ...(unanswered ? { greenhouseRequestsUnanswered: unanswered } : {}),
    stoppedBecause: budgetReached
      ? "charging_limit"
      : pushed >= maxJobs
        ? (freePlanCapped ? "free_plan_limit" : "maxJobs")
        : timeLimited ? "time_limit" : indexError ? "index_error" : "completed",
    source: manifest
      ? { type: "index", collectedAt: manifest.indexedAt, jobs: manifest.totalJobs, companies: manifest.companies }
      : { type: "live" },
    ...(freePlanCapped && pushed >= maxJobs ? { freePlan: FREE_PLAN_NOTE } : {}),
    filters: { remoteOnly, titleKeywords, locationKeywords, postedWithinDays, onlyWithSalary, minAnnualSalary, salaryCurrencies, ...(broad ? { platforms } : {}), maxJobsPerCompany },
    ...(tip ? { tip } : {}),
    ...(pushed > 0 ? { review: REVIEW_ASK, reviewUrl: REVIEW_URL } : {}),
    ...(noResults ? { noResults } : {}),
    finishedAt: new Date().toISOString(),
  });

  log.info(
    `Done. ${pushed} jobs from ${companiesOk} companies` + (manifest ? "." : ` (${companiesFailed} empty or unreachable).`),
  );
  if (tip) log.info(`Tip: ${tip}`);
  if (pushed > 0) log.info(REVIEW_ASK);
  const hitFreeCap = freePlanCapped && pushed >= maxJobs;
  if (hitFreeCap) log.warning(FREE_PLAN_NOTE);
  await Actor.exit(
    hitFreeCap
      ? FREE_PLAN_NOTE
      : timeLimited
        ? `Stopped early to stay inside the run's time limit: ${pushed} jobs delivered. Use a longer timeout to search every company.`
        : pushed > 0 ? finishMessage(pushed, successfulRuns) : (noResults ?? undefined),
  );
} catch (err) {
  // Actor.fail marks the run FAILED with the reason; exiting normally here
  // used to report crashed runs as SUCCEEDED (found 3 Oct 2026).
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

// ------------------------------------------------------------------ helpers

/** What a run fetches: a Greenhouse / Lever / Ashby board, or one Workday career site. */
/** `company`: which of the caller's named companies this board belongs to (a name can mean several boards). */
type Target = ({ ats: Ats; slug: string } | { ats: "workday"; site: Site }) & { company?: number };

/**
 * Load the curated company registry that ships with the Actor image.
 *
 * Reads a plain JSON file rather than the SQLite database on purpose:
 *
 *  1. `apify push` honours .gitignore, which excludes `data/` -- the database
 *     never reached the build context, and the first push failed on exactly
 *     this (2026-08-08).
 *  2. Shipping JSON means the Actor image needs no native SQLite module at
 *     all, removing a compile step that could break the build.
 *
 * `scripts/discover-companies.ts` writes the database; `npm run jobs:export`
 * turns it into this file. The database stays the working store, the JSON is
 * the shipped artifact.
 */
async function loadCuratedTargets(): Promise<Array<{ ats: Ats; slug: string }>> {
  try {
    const { readFile } = await import("node:fs/promises");
    const url = new URL("./companies.json", import.meta.url);
    const rows = JSON.parse(await readFile(url, "utf8")) as Array<{ ats: Ats; slug: string }>;
    if (rows.length) return rows.map((r) => ({ ats: r.ats, slug: r.slug }));
  } catch (err) {
    log.warning(`Curated registry unavailable (${String(err)}); falling back to the seed list.`);
  }

  const { SEED_COMPANIES } = await import("./seed.ts");
  return SEED_COMPANIES.flatMap((name) =>
    VERIFIED_ATS.map((ats) => ({ ats, slug: name.toLowerCase().replace(/[^a-z0-9]/g, "") })),
  );
}
