/**
 * Apify Actor entry point -- "Google News Scraper".
 *
 * One row per article: headline, publisher, publish time, the real article
 * URL (decoded from Google's redirect link) and the Google News link, from
 * searches (with Google's operators and date filters), topics, top stories or
 * copied topic links, in any edition (country and language).
 *
 * Google's feeds return at most 100 articles. With a date range, a search
 * that hits 100 is split into smaller windows (down to one day), so a
 * month of news on a busy topic can return thousands of articles.
 *
 * MONETIZATION: pay-per-event, `article` per row delivered.
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { MONITOR_STORE, SeenIds, monitorKey, type MonitorState } from "./monitor.ts";
import { TOPICS, articleSignature, decodeBody, feedFromLink, parseDecoded, parseFeed, searchUrl, topicUrl, withDates, type Article, type Topic } from "./news.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["url", "googleNewsUrl"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/google-news-scraper";
const EVENT = "article";
const WORKERS = 4;
const DECODE_BATCH = 20;
const DAY = 86_400_000;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

interface Input {
  queries?: string[];
  topics?: string[];
  topicUrls?: string[];
  edition?: string;
  timeframe?: "any" | "1h" | "1d" | "7d" | "30d" | "1y";
  dateFrom?: string;
  dateTo?: string;
  maxArticlesPerQuery?: number;
  decodeUrls?: boolean;
  onlyNewArticles?: boolean;
  monitorName?: string;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

interface Found extends Article {
  sourceQuery: string;
  position: number;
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
  const queries = (input.queries ?? []).map((q) => q.trim()).filter(Boolean);
  const topics = (input.topics ?? []).map((t) => t.trim().toUpperCase()).filter((t): t is Topic => t === "TOP" || (TOPICS as readonly string[]).includes(t));
  const links = (input.topicUrls ?? []).map((t) => t.trim()).filter(Boolean);
  if (!queries.length && !topics.length && !links.length) throw new Error("Add at least one search term, topic or Google News topic link.");
  const edition = input.edition?.trim() || "US:en";
  const perQuery = Math.max(1, Math.floor(input.maxArticlesPerQuery ?? 100));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 5000));
  const decode = input.decodeUrls ?? true;
  for (const [k, v] of [["Date from", input.dateFrom], ["Date to", input.dateTo]] as const) {
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${k} must be a date like 2026-01-31.`);
  }
  // A timeframe longer than a day becomes a date range when more than 100 articles are wanted, so it can be split.
  const whenDays = { "7d": 7, "30d": 30, "1y": 365 }[input.timeframe ?? ""] as number | undefined;
  let from = input.dateFrom, to = input.dateTo;
  if (!from && !to && whenDays && perQuery > 100) {
    from = ymd(Date.now() - whenDays * DAY);
    to = ymd(Date.now() + DAY);
  }

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const client = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };

  const monitor = input.onlyNewArticles ? await Actor.openKeyValueStore(MONITOR_STORE) : null;
  const key = monitor ? monitorKey([queries, topics, links, edition, input.timeframe, input.dateFrom, input.dateTo], input.monitorName) : null;
  const prev = monitor && key ? await monitor.getValue<MonitorState>(key) : null;
  const seen = monitor ? new SeenIds(prev) : null;
  if (monitor) log.info(prev ? `Only new articles: skipping ${seen!.size.toLocaleString()} articles this search already delivered.` : "Only new articles: first run of this search, so every article is new.");

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function push(rows: Record<string, unknown>[]): Promise<number> {
    let n = Math.min(rows.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: workers push at the same moment.
    delivered += n;
    const res = await Actor.pushData(rows.slice(0, n), EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  const lister = client();
  /** A feed, following Google's redirects (topic feeds redirect to their locale's id). */
  async function feed(url: string) {
    for (let hop = 0; hop < 4; hop++) {
      let next = "";
      const xml = await lister.fetch(url, {}, (s, b, l) => {
        if (s === 200) return b.includes("<rss") ? { ok: b } : { retry: "not a feed" };
        if (s >= 300 && s < 400 && l) {
          next = l;
          return { ok: "" };
        }
        if (s === 404 || s === 400) return { gone: `HTTP ${s}` };
        return { retry: `HTTP ${s}` };
      });
      if (!next) return xml ? parseFeed(xml) : null;
      if (/consent\.google/.test(next)) throw new Error("Google asked for cookie consent; try a US proxy.");
      url = new URL(next, url).toString();
    }
    return null;
  }

  // 1. Collect articles per source.
  const found: Found[] = [];
  const runSeen = new Set<string>();
  const summary: Record<string, unknown>[] = [];
  const take = (label: string, articles: Article[], room: number) => {
    let n = 0;
    for (const a of articles) {
      if (n >= room) break;
      if (!a.articleId || runSeen.has(a.articleId) || seen?.has(a.articleId)) continue;
      runSeen.add(a.articleId);
      found.push({ ...a, sourceQuery: label, position: n + 1 });
      n++;
    }
    return n;
  };

  for (const q of queries) {
    if (done()) break;
    try {
      let got = 0;
      if (from || to) {
        // Windows of [start, end) days, split in half while a window hits Google's 100 cap.
        const start = from ? Date.parse(from) : Date.now() - 365 * DAY;
        const end = to ? Date.parse(to) : Date.now() + DAY;
        const stack: [number, number][] = [[start, end]];
        let windows = 0;
        while (stack.length && got < perQuery && !done() && windows < 400) {
          const [a, b] = stack.pop()!;
          windows++;
          const f = await feed(searchUrl(withDates(q, { from: ymd(a), to: ymd(b) }), edition));
          const arts = f?.articles ?? [];
          if (arts.length >= 100 && b - a > DAY) {
            const mid = a + Math.round((b - a) / 2 / DAY) * DAY;
            // Newest window first, so the newest articles fill the cap.
            stack.push([a, mid], [mid, b]);
            continue;
          }
          got += take(q, arts, perQuery - got);
        }
        if (windows > 1) log.info(`"${q}": searched ${windows} date windows.`);
      } else {
        const f = await feed(searchUrl(withDates(q, { when: input.timeframe }), edition));
        got = take(q, f?.articles ?? [], perQuery);
      }
      summary.push({ source: `search: ${q}`, articles: got });
      log.info(`Search "${q}": ${got} articles.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Search "${q}" failed: ${msg}`);
      summary.push({ source: `search: ${q}`, error: msg });
    }
  }
  const feeds: [string, string | null][] = [
    ...topics.map((t): [string, string] => [`topic: ${t}`, topicUrl(t, edition)]),
    ...links.map((l): [string, string | null] => [l, feedFromLink(l, edition)]),
  ];
  for (const [label, url] of feeds) {
    if (done()) break;
    if (!url) {
      log.warning(`Not a Google News topic link, skipped: ${label}`);
      continue;
    }
    try {
      const f = await feed(url);
      const n = take(label, f?.articles ?? [], perQuery);
      summary.push({ source: label, feedTitle: f?.title ?? null, articles: n });
      log.info(`${f?.title ?? label}: ${n} articles.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`${label} failed: ${msg}`);
      summary.push({ source: label, error: msg });
    }
  }
  const wanted = found.slice(0, Math.max(0, maxResults - delivered));
  log.info(`${wanted.length} articles to deliver${decode ? ", decoding their links" : ""}.`);

  // 2. Decode links in batches, then push.
  let undecoded = 0;
  async function articlePage(c: Client, id: string) {
    let url = `https://news.google.com/rss/articles/${id}`;
    for (let hop = 0; hop < 4; hop++) {
      let next = "";
      const html = await c.fetch(url, {}, (s, b, l) => (s === 200 ? { ok: b } : s >= 300 && s < 400 && l ? ((next = l), { ok: "" }) : s === 404 ? { gone: "404" } : { retry: `HTTP ${s}` }));
      if (!next) return html ? articleSignature(html) : null;
      url = new URL(next, url).toString();
    }
    return null;
  }
  async function batch(c: Client, items: Found[]) {
    const urls = new Map<string, string>();
    if (decode) {
      const sigs = await Promise.all(items.map(async (a) => {
        try {
          const s = await articlePage(c, a.articleId);
          return s ? { id: a.articleId, ...s } : null;
        } catch {
          return null;
        }
      }));
      const ok = sigs.filter((s): s is { id: string; sg: string; ts: number } => s != null);
      if (ok.length) {
        try {
          const body = await c.fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", { body: decodeBody(ok), headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" } }, (s, b) => (s === 200 ? { ok: b } : { retry: `HTTP ${s}` }));
          const m = parseDecoded(body ?? "");
          ok.forEach((s, i) => m.has(i) && urls.set(s.id, m.get(i)!));
        } catch (err) {
          log.debug(`decode failed: ${err instanceof Error ? err.message : err}`);
        }
      }
    }
    const rows = items.map((a) => {
      const url = urls.get(a.articleId) ?? null;
      if (decode && !url) undecoded++;
      return {
        title: a.title,
        source: a.source,
        sourceUrl: a.sourceUrl,
        publishedAt: a.publishedAt,
        url,
        googleNewsUrl: a.googleNewsUrl,
        query: a.sourceQuery,
        position: a.position,
        edition,
        relatedArticles: a.related,
        scrapedAt: new Date().toISOString(),
      };
    });
    const n = await push(rows);
    if (seen) for (const a of items.slice(0, n)) seen.add(a.articleId, new Date().toISOString());
  }

  const queue: Found[][] = [];
  for (let i = 0; i < wanted.length; i += DECODE_BATCH) queue.push(wanted.slice(i, i + DECODE_BATCH));
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = client();
      for (let b = queue.shift(); b; b = queue.shift()) {
        if (done()) break;
        try {
          await batch(c, b);
        } catch (err) {
          log.warning(`A batch failed: ${err instanceof Error ? err.message : err}`);
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  if (monitor && key && seen) await monitor.setValue(key, seen.toState(prev));
  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    articles: delivered,
    undecodedLinks: undecoded,
    stoppedBecause,
    sources: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} articles delivered${decode ? `, ${undecoded} without a decoded link` : ""} (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("Google News didn't answer. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} articles delivered.`
      : delivered > 0 ? `${delivered} articles delivered. ${REVIEW_ASK}`
      : seen ? "No new articles since the last run."
      : "No articles found. Try a broader search or another edition.",
  );
}
