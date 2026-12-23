/**
 * Apify Actor entry point -- "Kleinanzeigen Scraper".
 *
 * Classified ads from Kleinanzeigen.de (formerly eBay Kleinanzeigen) by
 * keywords or any Kleinanzeigen search link (category, location, filters):
 * title, price (VB / Festpreis / Zu verschenken), postcode and city, date,
 * shipping, private or commercial seller, photo. Kleinanzeigen shows 50 pages
 * per search; above that the Actor continues through price ranges. Optional
 * ad pages add the full description, attributes, seller name and rating.
 * German residential IPs; bot checks are never solved, only retried.
 *
 * MONETIZATION: pay-per-event.
 *   ad          -- an ad from a search
 *   ad-details  -- an ad with its ad page (instead of `ad`)
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Blocked, Client } from "./client.ts";
import { KA, adIdOf, isBlocked, isSearchLink, keywordUrl, pageUrl, parseAd, parseSearch, type Ad } from "./ka.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["adId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/kleinanzeigen-scraper";
const EV_AD = "ad";
const EV_DETAILS = "ad-details";
const MAX_PAGES = 50;
const PRICE_EDGES = [0, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2500, 5000, 10000];

interface Input {
  keywords?: string[];
  startUrls?: (string | { url?: string })[];
  minPrice?: number;
  maxPrice?: number;
  sellerType?: "any" | "private" | "commercial";
  skipTopAds?: boolean;
  maxAdsPerSearch?: number;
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
  const searches: { label: string; url: string }[] = [];
  const adLinks: { label: string; url: string; id: string }[] = [];
  for (const k of input.keywords ?? []) if (k.trim()) searches.push({ label: k.trim(), url: keywordUrl(k) });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const id = adIdOf(raw);
    if (id) adLinks.push({ label: raw, url: raw.split("?")[0], id });
    else if (isSearchLink(raw)) searches.push({ label: raw, url: raw });
    else log.warning(`Not a Kleinanzeigen search or ad link, skipped: ${raw}`);
  }
  if (!searches.length && !adLinks.length) throw new Error('Add keywords (e.g. "iphone 15", "fahrrad") or Kleinanzeigen links.');

  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxAdsPerSearch ?? 250)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? false;
  const workers = Math.max(1, Math.min(20, Math.floor(input.maxConcurrency ?? 8)));
  const minP = input.minPrice ?? undefined, maxP = input.maxPrice ?? undefined;
  const keep = (a: Ad) => (!input.skipTopAds || !a.isTopAd) && (!input.sellerType || input.sellerType === "any" || a.sellerType === input.sellerType);

  // German residential IPs (Kleinanzeigen refuses datacenter IPs).
  const custom = input.proxyConfiguration as { useApifyProxy?: boolean; apifyProxyGroups?: string[]; proxyUrls?: string[] } | undefined;
  const ownProxies = custom && (custom.useApifyProxy === false || custom.proxyUrls?.length || custom.apifyProxyGroups?.length);
  const proxy = await Actor.createProxyConfiguration(ownProxies ? (custom as any) : { groups: ["RESIDENTIAL"], countryCode: "DE" });
  const clients: Client[] = [];
  const pool: Client[] = [];
  const take = () => pool.pop() ?? (() => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, maxAttempts: 8, timeoutMs: 40_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  })();
  async function page<T>(url: string, parse: (h: string) => T | null, what: string): Promise<T | null> {
    const c = take();
    try {
      return await c.fetch(url, { headers: { "accept-language": "de-DE,de;q=0.9" } }, (status, body) => {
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
  let delivered = 0, detailFailures = 0;
  const reserved: Record<string, number> = { [EV_AD]: 0, [EV_DETAILS]: 0 };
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
    reserved[EV_AD] += basic.length;
    await push(basic, EV_AD);
    if (free.length) await Actor.pushData(free);
  }

  let active = 0;
  const waiting: (() => void)[] = [];
  async function adPage(url: string) {
    if (active >= workers) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await page(url, (h) => parseAd(h), "ad page");
    } catch (err) {
      return { error: err instanceof Blocked ? "Kleinanzeigen kept showing a bot check" : err instanceof Error ? err.message : String(err) };
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  const seen = new Set<string>();
  const now = () => new Date().toISOString();
  async function deliver(ads: Ad[], label: string, got: { n: number }, extra: Record<string, unknown>) {
    const fresh = ads.filter((a) => keep(a) && !seen.has(a.adId) && (seen.add(a.adId), true)).slice(0, Math.max(0, perSearch - got.n));
    if (!fresh.length) return;
    const ctx = { searchQuery: label, ...extra };
    if (!details) {
      const k = reserve(fresh.length, EV_AD);
      got.n += k;
      await push(fresh.slice(0, k).map((a) => ({ ...a, ...ctx, scrapedAt: now() })), EV_AD);
      return;
    }
    const k = reserve(fresh.length, EV_DETAILS);
    got.n += k;
    const rows = await Promise.all(
      fresh.slice(0, k).map(async (a) => {
        const d = await adPage(a.url);
        if (d && !("error" in d)) return { ...a, ...d, title: a.title ?? d.title, postedAt: a.postedAt ?? d.postedAt, ...ctx, detailsError: null, scrapedAt: now() };
        detailFailures++;
        return { ...a, ...ctx, detailsError: d ? d.error : "ad no longer online", scrapedAt: now() };
      }),
    );
    await pushDetailed(rows, EV_DETAILS);
  }

  const summary: Record<string, unknown>[] = [];
  async function runSearch(s: { label: string; url: string }) {
    const got = { n: 0 };
    let pages = 0;
    let total: number | null = null;
    async function pass(lo?: number, hi?: number, slice?: string): Promise<boolean> {
      for (let p = 1; p <= MAX_PAGES && got.n < perSearch && !done(); p++) {
        let r;
        try {
          r = await page(pageUrl(s.url, p, lo, hi), (h) => parseSearch(h), "search");
        } catch (err) {
          log.warning(`"${s.label}"${slice ? ` (${slice} €)` : ""} page ${p}: ${err instanceof Error ? err.message : err}`);
          return false;
        }
        if (!r || !r.ads.length) return false;
        pages++;
        if (!slice) total ??= r.total;
        await deliver(r.ads, s.label, got, { page: p, priceSlice: slice ?? null });
        // A short result list ends here; Kleinanzeigen stops at 50 pages.
        if (r.total != null && p * 25 >= r.total) return false;
        if (p === MAX_PAGES) return true;
      }
      return false;
    }
    const capped = await pass(minP, maxP);
    if (capped && got.n < perSearch && !done() && minP == null && maxP == null) {
      log.info(`"${s.label}": Kleinanzeigen stops at 50 pages; continuing by price range.`);
      for (let i = 0; i < PRICE_EDGES.length && got.n < perSearch && !done(); i++) {
        const lo = PRICE_EDGES[i], hi = PRICE_EDGES[i + 1];
        await pass(lo, hi === undefined ? undefined : hi - 1, hi === undefined ? `${lo}+` : `${lo}-${hi - 1}`);
      }
    }
    summary.push({ source: s.label, ads: got.n, kleinanzeigenTotal: total, pages });
    log.info(`"${s.label}": ${got.n} ads from ${pages} pages (Kleinanzeigen shows ${total ?? "?"}).`);
    await Actor.setStatusMessage(`${delivered} ads so far.`);
  }

  async function runAdLinks() {
    await Promise.all(
      adLinks.map(async (l) => {
        if (done() || seen.has(l.id)) return;
        seen.add(l.id);
        const d = await adPage(l.url);
        if (!d || "error" in d) {
          detailFailures++;
          await Actor.pushData({ adId: l.id, url: l.url, searchQuery: l.label, detailsError: d ? d.error : "ad no longer online", scrapedAt: now() });
          return;
        }
        if (!reserve(1, EV_DETAILS)) return;
        await push([{ adId: l.id, url: l.url, ...d, searchQuery: l.label, detailsError: null, scrapedAt: now() }], EV_DETAILS);
      }),
    );
  }

  const queue = [...searches];
  await Promise.all([
    runAdLinks(),
    ...Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) await runSearch(s);
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", { ads: delivered, adPagesFailed: detailFailures, searches: summary, requests, ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10, stoppedBecause, finishedAt: now() });
  log.info(`Done. ${delivered} ads (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && searches.length && summary.every((s) => !s.pages)) throw new Error("No ads could be collected. Kleinanzeigen may be showing bot checks; try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} ads. ${REVIEW_ASK}` : "No ads found.");
}

void KA;
