/**
 * Apify Actor entry point -- "Website Content Crawler to Markdown".
 *
 * Crawls websites from start URLs (following links within each site, and
 * optionally its sitemaps) and returns every page as clean Markdown and plain
 * text with its title, description, language and canonical URL: ready for
 * LLMs, RAG, vector databases and AI agents. Plain HTTP, no browser, so it is
 * fast and cheap; respects robots.txt by default.
 *
 * MONETIZATION: pay-per-event, `page` per page saved with content. Pages that
 * fail or are empty are free.
 */
import { Actor, log } from "apify";
import { Fetcher } from "./fetch.ts";
import { DEFAULT_REMOVE, globToRegex, movedScope, pageContent, parseSitemap, robotsAllows, scopePath, sitemapsInRobots, type Mode } from "./content.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["url"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/website-content-crawler-markdown";
const EVENT = "page";
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|ico|bmp|tiff?|mp[34]|m4a|wav|ogg|webm|mov|avi|zip|gz|tgz|rar|7z|exe|dmg|msi|iso|apk|css|js|mjs|json|xml|rss|atom|txt|csv|xlsx?|docx?|pptx?|woff2?|ttf|eot|otf)(\?|$)/i;

interface Input {
  startUrls?: (string | { url?: string })[];
  maxCrawlPages?: number;
  maxCrawlDepth?: number;
  stayWithinStartPath?: boolean;
  includeUrlGlobs?: (string | { glob?: string })[];
  excludeUrlGlobs?: (string | { glob?: string })[];
  useSitemaps?: boolean;
  respectRobotsTxt?: boolean;
  htmlTransformer?: Mode;
  removeElementsCssSelector?: string;
  saveMarkdown?: boolean;
  saveText?: boolean;
  saveHtml?: boolean;
  maxConcurrency?: number;
  proxyConfiguration?: Record<string, unknown>;
}

const hostKey = (h: string) => h.toLowerCase().replace(/^www\./, "");
/** Same page for de-duplication: no #fragment, no trailing slash, no tracking parameters. */
function norm(u: string): string {
  const x = new URL(u);
  x.hash = "";
  for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|_hs)/i.test(k)) x.searchParams.delete(k);
  x.hostname = hostKey(x.hostname);
  return x.toString().replace(/\/(\?|$)/, "$1");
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
  const starts: URL[] = [];
  for (const s of input.startUrls ?? []) {
    let raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
    try {
      starts.push(new URL(raw));
    } catch {
      log.warning(`Not a URL, skipped: ${raw}`);
    }
  }
  if (!starts.length) throw new Error("Add at least one start URL (for example https://docs.apify.com).");
  const maxPages = Math.max(1, Math.floor(input.maxCrawlPages ?? 100));
  const maxDepth = Math.max(0, Math.floor(input.maxCrawlDepth ?? 20));
  const withinPath = input.stayWithinStartPath ?? true;
  const globs = (a: Input["includeUrlGlobs"]) => (a ?? []).map((g) => (typeof g === "string" ? g : g?.glob ?? "")).filter((g) => g.trim()).map(globToRegex);
  const include = globs(input.includeUrlGlobs);
  const exclude = globs(input.excludeUrlGlobs);
  const robots = input.respectRobotsTxt ?? true;
  const mode: Mode = input.htmlTransformer ?? "readability";
  const remove = input.removeElementsCssSelector ?? DEFAULT_REMOVE;
  const saveMd = input.saveMarkdown ?? true;
  const saveText = input.saveText ?? true;
  const saveHtml = input.saveHtml ?? false;
  const workers = Math.max(1, Math.min(50, Math.floor(input.maxConcurrency ?? 20)));

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const userGroups: string[] = ((input.proxyConfiguration as any)?.apifyProxyGroups ?? []) as string[];
  const usesApify = (input.proxyConfiguration as any)?.useApifyProxy ?? true;
  // A site that refuses datacenter IPs with a plain 403/429 is read from residential IPs instead.
  // (Challenge pages are never worked around; they are reported.)
  const residential = usesApify && !userGroups.includes("RESIDENTIAL") && (Actor.isAtHome() || process.env.APIFY_TOKEN)
    ? await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] })
    : undefined;
  const fetchers: Fetcher[] = [];
  const newFetcher = () => {
    const f = new Fetcher(proxy ? (sid) => proxy.newUrl(sid) : undefined, 25_000, residential ? (sid) => residential.newUrl(sid) : undefined);
    fetchers.push(f);
    return f;
  };
  const helper = newFetcher();

  // Scope per start URL: its host (with or without www) and, optionally, its folder.
  const scopes = starts.map((u) => ({ host: hostKey(u.hostname), path: withinPath ? scopePath(u.pathname) : "/" }));
  const residentialHosts = new Set<string>();
  const robotRules = new Map<string, Promise<(p: string) => boolean>>();
  const allowedByRobots = (u: URL) => {
    if (!robots) return Promise.resolve(true);
    const origin = u.origin;
    if (!robotRules.has(origin))
      robotRules.set(
        origin,
        helper.get(`${origin}/robots.txt`).then((r) => ("error" in r || /<html/i.test(r.html.slice(0, 500)) ? () => true : robotsAllows(r.html))),
      );
    return robotRules.get(origin)!.then((f) => f(u.pathname + u.search));
  };
  const inScope = (u: URL) => {
    if (!/^https?:$/.test(u.protocol) || SKIP_EXT.test(u.pathname)) return false;
    const h = hostKey(u.hostname);
    if (!scopes.some((s) => s.host === h && u.pathname.startsWith(s.path))) return false;
    const full = u.toString();
    if (include.length && !include.some((r) => r.test(full))) return false;
    if (exclude.some((r) => r.test(full))) return false;
    return true;
  };

  type Job = { url: string; depth: number; referrer: string | null; start: boolean };
  // One queue per site, served in turn, so one big site can't use up the page cap alone.
  const queues = new Map<string, Job[]>();
  let turn = 0;
  const waiting = () => [...queues.values()].reduce((n, q) => n + q.length, 0);
  const next = (): Job | undefined => {
    const qs = [...queues.values()].filter((q) => q.length);
    if (!qs.length) return undefined;
    return qs[turn++ % qs.length].shift();
  };
  const seen = new Set<string>();
  const add = (url: string, depth: number, referrer: string | null, start = false) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return;
    }
    if (!start && !inScope(u)) return;
    const k = norm(u.toString());
    if (seen.has(k)) return;
    seen.add(k);
    const h = hostKey(u.hostname);
    if (!queues.has(h)) queues.set(h, []);
    queues.get(h)!.push({ url: u.toString(), depth, referrer, start });
  };
  for (const u of starts) add(u.toString(), 0, null, true);

  if (input.useSitemaps) {
    for (const s of starts) {
      const maps = new Set<string>();
      const r = await helper.get(`${s.origin}/robots.txt`);
      if (!("error" in r)) for (const m of sitemapsInRobots(r.html)) maps.add(m);
      if (!maps.size) maps.add(`${s.origin}/sitemap.xml`);
      let read = 0, found = 0;
      const todo = [...maps];
      while (todo.length && read < 30 && found < maxPages * 3) {
        const m = todo.shift()!;
        read++;
        const x = await helper.get(m);
        if ("error" in x) continue;
        const { urls, index } = parseSitemap(x.html);
        if (index) todo.push(...urls.filter((u) => !/\.gz$/i.test(u)));
        else
          for (const u of urls) {
            const before = seen.size;
            add(u, 1, m);
            if (seen.size > before) found++;
          }
      }
      log.info(`${s.hostname}: ${found} pages from ${read} sitemap file(s).`);
    }
  }

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failed = 0, empty = 0, disallowed = 0;
  let budgetReached = false;
  const failures: { url: string; error: string }[] = [];
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxPages || outOfTime();
  let reserved = 0;

  async function crawl(f: Fetcher, job: Job) {
    const u = new URL(job.url);
    if (!job.start && !(await allowedByRobots(u))) {
      disallowed++;
      return;
    }
    // Reserve a slot before the fetch so parallel workers don't overshoot the page cap.
    if (reserved >= maxPages) return;
    reserved++;
    let release = true;
    try {
      const host = hostKey(u.hostname);
      let page = residentialHosts.has(host) ? await f.getResidential(job.url) : await f.get(job.url);
      if ("error" in page && /^blocked/.test(page.error) && residential && !residentialHosts.has(host)) {
        f.residentialFallbacks++;
        page = await f.getResidential(job.url);
        if (!("error" in page)) residentialHosts.add(host);
      }
      if ("error" in page) {
        failed++;
        if (failures.length < 200) failures.push({ url: job.url, error: page.error });
        return;
      }
      const finalKey = norm(page.url);
      if (finalKey !== norm(job.url)) {
        if (seen.has(finalKey) && !job.start) return; // redirected to a page we already have
        seen.add(finalKey);
        // A start page that has moved: its folder moved with it, so follow it there.
        const moved = job.start && withinPath ? movedScope(job.url, page.url) : null;
        if (moved) scopes.push({ host, path: moved });
      }
      const c = pageContent(page.html, page.url, { remove, mode, keepHtml: saveHtml });
      if (job.depth < maxDepth) for (const l of c.links) add(l, job.depth + 1, page.url);
      if (!c.text.trim()) {
        empty++;
        return;
      }
      if (isPpe && Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) < 1) {
        budgetReached = true;
        return;
      }
      release = false;
      delivered++;
      const row: Record<string, unknown> = {
        url: page.url,
        crawl: { loadedUrl: page.url, requestedUrl: job.url, loadedAt: new Date().toISOString(), referrerUrl: job.referrer, depth: job.depth, httpStatusCode: page.status },
        metadata: { canonicalUrl: c.canonicalUrl, title: c.title, description: c.description, author: c.author, languageCode: c.languageCode, openGraph: c.openGraph },
      };
      if (saveMd) row.markdown = c.markdown;
      if (saveText) row.text = c.text;
      if (saveHtml) row.html = c.html;
      const res = await Actor.pushData(row, EVENT);
      if (res?.eventChargeLimitReached) budgetReached = true;
    } finally {
      if (release) reserved--;
    }
  }

  let active = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const f = newFetcher();
      while (!done()) {
        const job = next();
        if (!job) {
          if (!active) break;
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
        active++;
        try {
          await crawl(f, job);
        } catch (err) {
          failed++;
          if (failures.length < 200) failures.push({ url: job.url, error: err instanceof Error ? err.message : String(err) });
        } finally {
          active--;
        }
        if ((delivered + failed) % 100 === 0 && delivered) await Actor.setStatusMessage(`${delivered} pages saved, ${waiting()} waiting.`);
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxPages ? "maxCrawlPages" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    pagesSaved: delivered,
    pagesEmpty: empty,
    pagesFailed: failed,
    blockedByRobotsTxt: disallowed,
    pagesFound: seen.size,
    residentialSites: [...residentialHosts],
    requests: fetchers.reduce((n, f) => n + f.requests, 0),
    stoppedBecause,
    failures: failures.slice(0, 50),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} pages saved, ${failed} failed, ${empty} empty, ${disallowed} skipped by robots.txt (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && failed) throw new Error(`No page could be read. First error: ${failures[0]?.error ?? "unknown"}`);
  await Actor.exit(delivered > 0 ? `${delivered} pages saved. ${REVIEW_ASK}` : "No pages with content found.");
}
