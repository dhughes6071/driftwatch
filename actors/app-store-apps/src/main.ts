/**
 * Apify Actor entry point -- "App Store Scraper" (apps).
 *
 * One row per app: name, developer, price, rating and rating count, category,
 * version and update date, size, languages, description, screenshots and
 * links, from App Store searches, top charts (by country and category), app
 * links or ids, and developers' full catalogs. Uses Apple's own public feeds.
 *
 * MONETIZATION: pay-per-event, `app` per row delivered.
 */
import { Actor, log } from "apify";
import { Client } from "./client.ts";
import { CHARTS, GENRES, chartUrl, lookupUrl, parseChart, parseRef, parseResults, searchUrl, type App, type Chart } from "./apple.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["appId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/app-store-scraper";
const EVENT = "app";
const LOOKUP_BATCH = 100;

interface Input {
  searchTerms?: string[];
  charts?: string[];
  categories?: string[];
  apps?: string[];
  countries?: string[];
  maxResultsPerQuery?: number;
  minRating?: number;
  minRatingCount?: number;
  onlyFree?: boolean;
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
  const terms = (input.searchTerms ?? []).map((t) => t.trim()).filter(Boolean);
  const charts = (input.charts ?? []).map((c) => c.trim()).filter((c): c is Chart => c in CHARTS);
  const cats = (input.categories?.length ? input.categories : ["all"]).map((c) => c.trim().toLowerCase()).filter((c) => c in GENRES);
  const refs = (input.apps ?? []).map((a) => ({ raw: a, ref: parseRef(a) }));
  for (const r of refs) if (!r.ref) log.warning(`Not an App Store link or id, skipped: ${r.raw}`);
  if (!terms.length && !charts.length && !refs.some((r) => r.ref)) throw new Error("Add a search term, a chart, or app or developer links.");
  const countries = [...new Set((input.countries?.length ? input.countries : ["us"]).map((c) => c.trim().toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)))];
  if (!countries.length) throw new Error("Countries must be 2-letter codes such as us, gb, de.");
  const perQuery = Math.max(1, Math.min(200, Math.floor(input.maxResultsPerQuery ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 5000));

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
  const get = (url: string) => c.fetch(url, {}, (s, b) => (s === 200 ? { ok: b } : s === 400 || s === 404 ? { gone: `HTTP ${s}` } : { retry: `HTTP ${s}` }));

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  let filtered = 0;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  const keep = (a: App) => {
    const ok =
      (input.minRating == null || (a.rating ?? 0) >= input.minRating) &&
      (input.minRatingCount == null || (a.ratingCount ?? 0) >= input.minRatingCount) &&
      (!input.onlyFree || a.price === 0);
    if (!ok) filtered++;
    return ok;
  };

  async function push(rows: Record<string, unknown>[]) {
    let n = Math.min(rows.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    delivered += n;
    const res = await Actor.pushData(rows.slice(0, n), EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  /** Full details for app ids, in the given order (the lookup API returns them in any order). */
  async function lookup(ids: string[], country: string): Promise<App[]> {
    const byId = new Map<string, App>();
    for (let i = 0; i < ids.length; i += LOOKUP_BATCH) {
      const apps = parseResults((await get(lookupUrl(ids.slice(i, i + LOOKUP_BATCH), country))) ?? "") ?? [];
      for (const a of apps) byId.set(a.appId, a);
    }
    return ids.map((id) => byId.get(id)).filter((a): a is App => a != null);
  }

  const summary: Record<string, unknown>[] = [];
  const stamp = () => new Date().toISOString();

  for (const country of countries) {
    for (const t of terms) {
      if (done()) break;
      try {
        const apps = (parseResults((await get(searchUrl(t, country, perQuery))) ?? "") ?? []).slice(0, perQuery);
        const rows = apps.filter(keep).map((a, i) => ({ ...a, source: "search", query: t, rank: i + 1, country, scrapedAt: stamp() }));
        const n = await push(rows);
        summary.push({ source: `search: ${t}`, country, apps: n });
        log.info(`Search "${t}" (${country.toUpperCase()}): ${n} apps.`);
      } catch (err) {
        summary.push({ source: `search: ${t}`, country, error: err instanceof Error ? err.message : String(err) });
      }
    }
    for (const ch of charts) {
      for (const cat of cats) {
        if (done()) break;
        try {
          const chart = parseChart((await get(chartUrl(ch, country, GENRES[cat], perQuery))) ?? "");
          const ids = (chart?.ids ?? []).slice(0, perQuery);
          const apps = await lookup(ids, country);
          const rank = new Map(ids.map((id, i) => [id, i + 1]));
          const rows = apps.filter(keep).map((a) => ({ ...a, source: "chart", chart: ch, category: cat, chartTitle: chart?.title ?? null, rank: rank.get(a.appId), country, scrapedAt: stamp() }));
          const n = await push(rows);
          summary.push({ source: `chart: ${ch} / ${cat}`, country, apps: n });
          log.info(`${chart?.title ?? ch} — ${cat} (${country.toUpperCase()}): ${n} apps.`);
        } catch (err) {
          summary.push({ source: `chart: ${ch} / ${cat}`, country, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }
    const appIds = refs.filter((r) => r.ref?.kind === "app").map((r) => r.ref!.id);
    if (appIds.length && !done()) {
      const apps = await lookup(appIds, country);
      const n = await push(apps.filter(keep).map((a) => ({ ...a, source: "app", country, scrapedAt: stamp() })));
      summary.push({ source: "apps", country, apps: n, notFound: appIds.length - apps.length });
      if (apps.length < appIds.length) log.warning(`${appIds.length - apps.length} apps aren't in the ${country.toUpperCase()} App Store.`);
    }
    for (const r of refs.filter((x) => x.ref?.kind === "developer")) {
      if (done()) break;
      try {
        const apps = (parseResults((await get(lookupUrl([r.ref!.id], country, true))) ?? "") ?? []).slice(0, Math.max(perQuery, 200));
        const n = await push(apps.filter(keep).map((a) => ({ ...a, source: "developer", query: r.raw, country, scrapedAt: stamp() })));
        summary.push({ source: `developer: ${r.raw}`, country, apps: n });
        log.info(`Developer ${apps[0]?.developer ?? r.ref!.id} (${country.toUpperCase()}): ${n} apps.`);
      } catch (err) {
        summary.push({ source: `developer: ${r.raw}`, country, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { apps: delivered, filteredOut: filtered, stoppedBecause, sources: summary, requests: c.requests, ipSwitches: c.rotations, finishedAt: stamp() });
  log.info(`Done. ${delivered} apps delivered, ${filtered} left out by your filters (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("The App Store didn't answer. Please try again in a few minutes.");
  await Actor.exit(delivered > 0 ? `${delivered} apps delivered. ${REVIEW_ASK}` : "No apps matched. Loosen the filters or try another country.");
}
