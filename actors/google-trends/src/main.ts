/**
 * Apify Actor entry point -- "Google Trends Scraper".
 *
 * Explore mode: one row per search (a keyword, or up to 5 keywords compared),
 * with interest over time, interest by region and related queries/topics.
 * Trending-now mode: one row per trending search, per country.
 *
 * MONETIZATION: pay-per-event. `search` per explore row, `trend` per
 * trending-now row.
 */
import { Actor, log } from "apify";
import {
  TrendsClient, exploreLink, exploreUrl, geoCode, guarded, parseGeo, parseRelated, parseTimeline, parseTrending, parseWidgets,
  parseSearchLine, parseTrendingPage, timeRange, trendingPageUrl, trendingUrl, TRENDING_HOURS, type ExploreQuery, type Related,
} from "./trends.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard("json");

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/google-trends-scraper";

interface Input {
  mode?: "explore" | "trendingNow";
  searchTerms?: string[];
  geo?: string;
  timeRange?: string;
  customTimeRange?: string;
  category?: number | string;
  property?: string;
  includeRegions?: boolean;
  includeRelated?: boolean;
  trendingCountries?: string[];
  trendingHours?: number | string;
  trendingCategories?: string[];
  onlyActiveTrends?: boolean;
  maxTrendsPerCountry?: number;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

const WORKERS = 4;

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const mode = input.mode ?? "explore";
  const maxResults = Math.max(1, input.maxResults ?? 1000);
  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] });
  const newClient = () => new TrendsClient({ proxyUrl: proxy ? (s) => proxy.newUrl(s) : undefined, log: (m) => log.debug(m) });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Pushes up to the caps; counts from the budget check (the owner's own runs report chargedCount 0). */
  async function push(items: Record<string, unknown>[], event: string): Promise<number> {
    let n = Math.min(items.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: parallel searches call this at the same moment (a cap of 3 once let 6 through).
    delivered += n;
    const res = await Actor.pushData(items.slice(0, n), event);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  const clients: TrendsClient[] = [];
  const summary: Record<string, unknown>[] = [];

  if (mode === "trendingNow") {
    const countries = (input.trendingCountries?.length ? input.trendingCountries : ["US"]).map((c) => geoCode(c) || "US");
    const hours = Number(input.trendingHours ?? 24);
    if (!(TRENDING_HOURS as readonly number[]).includes(hours)) throw new Error(`Trending window must be one of ${TRENDING_HOURS.join(", ")} hours.`);
    const wantCats = new Set((input.trendingCategories ?? []).map((c) => String(c).trim().toLowerCase()).filter(Boolean));
    const catOk = (names: string[], ids: number[]) =>
      !wantCats.size || names.some((n) => wantCats.has(n.toLowerCase())) || ids.some((i) => wantCats.has(String(i)));
    const perCountry = Math.max(1, input.maxTrendsPerCountry ?? 100);
    const client = newClient();
    clients.push(client);
    for (const geo of [...new Set(countries)]) {
      if (done()) break;
      try {
        // The Trending Now page lists every trend (hundreds); the RSS feed only the top 10, but with news.
        const page = parseTrendingPage((await client.fetch(trendingPageUrl(geo, hours)))!);
        let feed: ReturnType<typeof parseTrending> = [];
        try {
          feed = parseTrending((await client.fetch(trendingUrl(geo)))!);
        } catch (err) {
          log.debug(`News feed for ${geo} unavailable: ${err instanceof Error ? err.message : err}`);
        }
        const byTitle = new Map(feed.map((t) => [t.title.toLowerCase(), t]));
        let items: Record<string, unknown>[];
        let source: string;
        if (page && page.length) {
          source = "trending page";
          items = page
            .filter((t) => (!input.onlyActiveTrends || t.active) && catOk(t.categories, t.categoryIds))
            .map((t) => {
              const f = byTitle.get(t.title.toLowerCase());
              return { ...t, approxTrafficNumber: t.searchVolume, picture: f?.picture ?? null, pictureSource: f?.pictureSource ?? null, news: f?.news ?? [] };
            });
        } else {
          source = "news feed";
          log.warning(`${geo}: the full Trending Now list wasn't available; returning Google's top-10 feed instead.`);
          items = feed.map((t) => ({ ...t, searchVolume: t.approxTrafficNumber }));
        }
        const rows = items.slice(0, perCountry).map((t, i) => ({
          country: geo,
          window: `${hours}h`,
          rank: i + 1,
          ...t,
          exploreUrl: `https://trends.google.com/trends/explore?q=${encodeURIComponent(String(t.title))}&geo=${geo}&date=now%207-d&hl=en-US`,
          scrapedAt: new Date().toISOString(),
        }));
        const n = await push(rows, "trend");
        summary.push({ country: geo, source, found: items.length, delivered: n });
        log.info(`${geo}: ${items.length} trending searches in the past ${hours} h (${source}), ${n} delivered.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log.warning(`Skipped trending searches for ${geo}: ${msg}`);
        summary.push({ country: geo, error: msg });
      }
    }
  } else {
    const lines = (input.searchTerms ?? []).map(parseSearchLine).filter((t) => t.length);
    if (!lines.length) throw new Error("Add at least one search term under Search terms (put up to 5 comma-separated terms on one line to compare them).");
    const geo = geoCode(input.geo);
    const time = timeRange(input.timeRange, input.customTimeRange);
    const category = Math.max(0, Math.floor(Number(input.category ?? 0)) || 0); // the schema sends ids as strings
    const property = input.property ?? "";
    const includeRegions = input.includeRegions ?? true;
    const includeRelated = input.includeRelated ?? true;

    const queue = lines.map((terms, i) => ({ terms, i }));
    const results: (Record<string, unknown> | null)[] = new Array(lines.length).fill(null);
    let nextToPush = 0;

    async function one(client: TrendsClient, terms: string[]): Promise<Record<string, unknown>> {
      const q: ExploreQuery = { terms, geo, time, category, property };
      const widgets = parseWidgets(guarded((await client.fetch(exploreUrl(q)))!), terms.length);
      const get = async (url: string) => {
        const body = await client.fetch(url, true);
        return body ? guarded(body) : null;
      };
      const tsW = widgets.find((w) => w.kind === "TIMESERIES");
      const geoW = widgets.find((w) => w.kind === "GEO_MAP" && w.termIndex == null);
      const timeline = tsW ? parseTimeline(await get(tsW.url), terms) : { points: [], averages: null };
      const regionsOut = includeRegions && geoW ? parseGeo(await get(geoW.url), terms) : undefined;
      let relatedQueries: Record<string, Related> | undefined;
      let relatedTopics: Record<string, Related> | undefined;
      if (includeRelated) {
        relatedQueries = {};
        relatedTopics = {};
        for (const w of widgets.filter((x) => (x.kind === "RELATED_QUERIES" || x.kind === "RELATED_TOPICS") && x.termIndex != null)) {
          const r = parseRelated(await get(w.url));
          const term = terms[w.termIndex!];
          if (w.kind === "RELATED_QUERIES") relatedQueries[term] = r;
          else if (r.top.length || r.rising.length) relatedTopics[term] = r;
        }
      }
      const last = timeline.points.filter((p) => !p.partial).at(-1);
      return {
        searchTerms: terms,
        geo: geo || "worldwide",
        timeRange: time,
        category,
        property: property || "web",
        averageInterest: timeline.averages ?? Object.fromEntries(terms.map((t) => [t, avg(timeline.points.map((p) => p.values[t]))])),
        latestInterest: last ? last.values : null,
        peak: Object.fromEntries(terms.map((t) => {
          const top = timeline.points.reduce<null | (typeof timeline.points)[number]>((b, p) => (!b || p.values[t] > b.values[t] ? p : b), null);
          return [t, top ? { date: top.date, label: top.label } : null];
        })),
        interestOverTime: timeline.points,
        ...(regionsOut ? { interestByRegion: regionsOut } : {}),
        ...(relatedQueries ? { relatedQueries } : {}),
        ...(relatedTopics && Object.keys(relatedTopics).length ? { relatedTopics } : {}),
        exploreUrl: exploreLink(q),
        scrapedAt: new Date().toISOString(),
      };
    }

    // Workers fetch in parallel; rows are pushed in input order.
    const flush = async () => {
      while (nextToPush < results.length && results[nextToPush] !== null) {
        const r = results[nextToPush]!;
        nextToPush++;
        if ("error" in r) continue;
        if (!(await push([r], "search"))) break;
      }
    };
    const workers = Array.from({ length: Math.min(WORKERS, queue.length) }, () => newClient());
    clients.push(...workers);
    await Promise.all(
      workers.map(async (client) => {
        for (let job = queue.shift(); job; job = queue.shift()) {
          if (done()) {
            results[job.i] = { error: "skipped (limit or time)" };
            continue;
          }
          try {
            results[job.i] = await one(client, job.terms);
            summary.push({ search: job.terms.join(", "), ok: true });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            log.warning(`Skipped "${job.terms.join(", ")}": ${msg}`);
            results[job.i] = { error: msg };
            summary.push({ search: job.terms.join(", "), error: msg });
          }
          await flush();
        }
      }),
    );
    await flush();
  }

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    mode,
    delivered,
    stoppedBecause,
    items: summary,
    requests: clients.reduce((s, c) => s + c.requests, 0),
    ipSwitches: clients.reduce((s, c) => s + c.rotations, 0),
    finishedAt: new Date().toISOString(),
  });
  const unit = mode === "trendingNow" ? "trending searches" : delivered === 1 ? "search" : "searches";
  log.info(`Done. ${delivered} ${unit} delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("Google Trends didn't answer for any of the searches. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} ${unit} delivered.`
      : delivered > 0 ? `${delivered} ${unit} delivered. ${REVIEW_ASK}`
      : "Nothing delivered. Check the search terms and filters.",
  );
}

function avg(xs: number[]): number {
  const v = xs.filter((x) => Number.isFinite(x));
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0;
}
