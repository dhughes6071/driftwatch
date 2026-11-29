/**
 * Apify Actor entry point -- app reviews from Google Play and the App Store.
 *
 * One row per review: rating, title, text, date, app version, thumbs-up,
 * developer reply (Google Play), reviewer name and the app's name. Optional
 * app-detail rows (rating, rating count, installs, genre, version...).
 *
 * The same code is published as separate Store listings: env FIXED_STORE
 * ("googlePlay" / "appStore") limits a listing to one store; STORE_LISTING is
 * its Store name, for the review link.
 *
 * MONETIZATION: pay-per-event, `review` per review row, `app` per app-detail row.
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { MONITOR_STORE, SeenIds, monitorKey, type MonitorState } from "./monitor.ts";
import {
  appleLookupUrl, appleParseLookup, appleParseRss, appleRssUrl, gpDetailsUrl, gpParseDetails, gpParseReviews, gpReviewsBody, gpReviewsUrl, parseApp,
  type AppDetails, type AppRef, type Review, type Store,
} from "./stores.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["type", "appId", "reviewId"]);

const FIXED_STORE = (process.env.FIXED_STORE ?? "") as Store | "";
const STORE_LISTING = process.env.STORE_LISTING || "app-reviews-scraper";
const REVIEW_ASK = `Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/${STORE_LISTING}`;
const WORKERS = 4;
const GP_PAGE = 150;

type Sort = "newest" | "relevant" | "rating" | "helpful";

interface Input {
  apps?: (string | { url?: string })[];
  countries?: string[];
  language?: string;
  sort?: Sort;
  stars?: (number | string)[];
  maxReviewsPerApp?: number;
  reviewsSince?: string;
  keywords?: string[];
  includeAppDetails?: boolean;
  onlyNewReviews?: boolean;
  monitorName?: string;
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
  const storeName = (s: Store) => (s === "googlePlay" ? "Google Play" : "App Store");
  const apps: AppRef[] = [];
  const seenApps = new Set<string>();
  for (const raw of input.apps ?? []) {
    const s = (typeof raw === "string" ? raw : raw?.url ?? "").trim();
    if (!s) continue;
    const a = parseApp(s, FIXED_STORE || undefined);
    if (!a) {
      log.warning(`Not an app link, package name or App Store id, skipped: ${s}`);
      continue;
    }
    if (FIXED_STORE && a.store !== FIXED_STORE) {
      log.warning(`${s} is ${a.store === "appStore" ? "an" : "a"} ${storeName(a.store)} app; this Actor reads ${storeName(FIXED_STORE)} only. Skipped.`);
      continue;
    }
    if (seenApps.has(`${a.store}:${a.id}`)) continue;
    seenApps.add(`${a.store}:${a.id}`);
    apps.push(a);
  }
  if (!apps.length) throw new Error(`Add at least one ${FIXED_STORE ? storeName(FIXED_STORE) : "Google Play or App Store"} app link or id.`);

  const countries = [...new Set((input.countries?.length ? input.countries : ["us"]).map((c) => c.trim().toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)))];
  if (!countries.length) throw new Error("Countries must be 2-letter codes such as us, gb, de.");
  const lang = (input.language ?? "en").trim() || "en";
  const sort: Sort = input.sort && ["newest", "relevant", "rating", "helpful"].includes(input.sort) ? input.sort : "newest";
  const stars = [...new Set((input.stars ?? []).map(Number).filter((n) => n >= 1 && n <= 5))].sort();
  const perApp = Math.max(1, Math.floor(input.maxReviewsPerApp ?? 500));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const since = input.reviewsSince ? new Date(input.reviewsSince) : null;
  if (since && Number.isNaN(since.getTime())) throw new Error(`"Reviews since" must be a date like 2026-01-31.`);
  const keywords = (input.keywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  const wantDetails = input.includeAppDetails ?? false;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };

  const monitor = input.onlyNewReviews ? await Actor.openKeyValueStore(MONITOR_STORE) : null;
  const key = monitor ? monitorKey([apps.map((a) => `${a.store}:${a.id}`).sort(), countries, lang, stars, keywords], input.monitorName) : null;
  const prev = monitor && key ? await monitor.getValue<MonitorState>(key) : null;
  const seen = monitor ? new SeenIds(prev) : null;
  if (monitor) log.info(prev ? `Only new reviews: skipping ${seen!.size.toLocaleString()} reviews this search already delivered.` : "Only new reviews: first run of this search, so every review is new.");

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let appRows = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Pushes rows within maxResults and the run's cost limit; counts from the budget check (owner runs report chargedCount 0). */
  async function push(rows: Record<string, unknown>[], event: "review" | "app"): Promise<number> {
    let n = event === "review" ? Math.min(rows.length, maxResults - delivered) : rows.length;
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: workers push at the same moment.
    if (event === "review") delivered += n;
    else appRows += n;
    const res = await Actor.pushData(rows.slice(0, n), event);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  const runSeen = new Set<string>();
  const keep = (r: Review) => {
    if (stars.length && (r.rating == null || !stars.includes(r.rating))) return false;
    if (since && r.date && new Date(r.date) < since) return false;
    if (keywords.length) {
      const hay = `${r.title ?? ""} ${r.text ?? ""}`.toLowerCase();
      if (!keywords.some((k) => hay.includes(k))) return false;
    }
    const id = `${r.store}:${r.reviewId}`;
    if (runSeen.has(id) || seen?.has(id)) return false;
    return true;
  };

  const summary: Record<string, unknown>[] = [];

  async function details(c: Client, a: AppRef, country: string): Promise<AppDetails | null> {
    if (a.store === "googlePlay") {
      const url = gpDetailsUrl(a.id, lang, country);
      return c.fetch(url, {}, (s, b) => (s === 404 ? { gone: "not found" } : s !== 200 ? { retry: `HTTP ${s}` } : (() => {
        const d = gpParseDetails(b, a.id, url);
        return d ? { ok: d } : { retry: "page without app data" };
      })()));
    }
    return c.fetch(appleLookupUrl(a.id, country), {}, (s, b) => {
      if (s !== 200) return { retry: `HTTP ${s}` };
      const d = appleParseLookup(b, a.id);
      return d ? { ok: d } : { gone: "not in this country's store" };
    });
  }

  async function one(c: Client, a: AppRef) {
    let got = 0;
    let found = 0;
    const app = await details(c, a, countries[0]);
    if (!app && a.store === "googlePlay") {
      log.warning(`Google Play has no app ${a.id}; skipped.`);
      summary.push({ app: a.input, store: a.store, error: "app not found" });
      return;
    }
    if (wantDetails && app) await push([{ type: "app", ...app, country: countries[0], scrapedAt: new Date().toISOString() }], "app");
    const base = (r: Review, country: string) => ({
      type: "review",
      ...r,
      appTitle: app?.title ?? null,
      country,
      language: r.store === "googlePlay" ? lang : null,
      scrapedAt: new Date().toISOString(),
    });
    const take = async (reviews: Review[], country: string) => {
      found += reviews.length;
      const rows = reviews.filter(keep).slice(0, perApp - got);
      for (const r of rows) runSeen.add(`${r.store}:${r.reviewId}`);
      if (!rows.length) return;
      const n = await push(rows.map((r) => base(r, country)), "review");
      if (seen) for (const r of rows.slice(0, n)) seen.add(`${r.store}:${r.reviewId}`, new Date().toISOString());
      got += n;
    };
    // Reviews sorted newest first can stop at the first page older than "since".
    const pastSince = (reviews: Review[]) => sort === "newest" && since != null && reviews.length > 0 && reviews.every((r) => r.date != null && new Date(r.date) < since);

    for (const country of countries) {
      if (got >= perApp || done()) break;
      if (a.store === "googlePlay") {
        const gpSort = sort === "helpful" ? "relevant" : sort;
        for (const star of stars.length ? stars : [null]) {
          let token: string | null = null;
          for (let page = 0; page < 2000 && got < perApp && !done(); page++) {
            const res = await c.fetch(gpReviewsUrl(lang, country), {
              body: gpReviewsBody(a.id, gpSort, GP_PAGE, token, star),
              headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8", origin: "https://play.google.com" },
            }, (s, b) => {
              if (s !== 200) return { retry: `HTTP ${s}` };
              const p = gpParseReviews(b, a.id, lang);
              return p ? { ok: p } : { retry: "answer without reviews data" };
            });
            if (!res) break;
            await take(res.reviews, country);
            if (!res.next || !res.reviews.length || pastSince(res.reviews)) break;
            token = res.next;
          }
        }
        // Google Play reviews don't depend on the country (only the language does), so one pass is enough.
        break;
      } else {
        const appleSort = sort === "newest" ? "newest" : "helpful";
        for (let page = 1; page <= 10 && got < perApp && !done(); page++) {
          const res = await c.fetch(appleRssUrl(a.id, country, page, appleSort), {}, (s, b) => {
            if (s === 400 || s === 404) return { gone: `HTTP ${s}` };
            if (s !== 200) return { retry: `HTTP ${s}` };
            const p = appleParseRss(b, a.id, country);
            return p ? { ok: p } : { retry: "unreadable feed" };
          });
          if (!res) break;
          await take(res.reviews, country);
          if (!res.hasNext || pastSince(res.reviews)) break;
        }
      }
    }
    summary.push({ app: a.input, store: a.store, appId: a.id, title: app?.title ?? null, reviewsSeen: found, delivered: got });
    log.info(`${storeName(a.store)} ${app?.title ?? a.id}: ${got} reviews delivered (${found} read).`);
  }

  const queue = [...apps];
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = newClient();
      for (let a = queue.shift(); a; a = queue.shift()) {
        if (done()) break;
        try {
          await one(c, a);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${a.input}: ${msg}`);
          summary.push({ app: a.input, store: a.store, error: msg });
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  if (monitor && key && seen) await monitor.setValue(key, seen.toState(prev));
  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    reviews: delivered,
    appRows,
    stoppedBecause,
    apps: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} reviews delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("None of the apps could be read. Check the links, or try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} reviews delivered.`
      : delivered > 0 ? `${delivered} reviews delivered. ${REVIEW_ASK}`
      : seen ? "No new reviews since the last run."
      : "No reviews matched. Loosen the filters or check the app links.",
  );
}
