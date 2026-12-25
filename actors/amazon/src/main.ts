/**
 * Apify Actor entry point -- "Amazon Product Scraper".
 *
 * Products from Amazon search results, category pages, Best Sellers lists and
 * product pages, on 21 Amazon marketplaces. Pages are fetched from datacenter
 * IPs first, then residential IPs in the marketplace's country. Bot checks are
 * never solved: the page is asked for again from another IP.
 *
 * MONETIZATION: pay-per-event.
 *   product          -- a product row from a search or Best Sellers list
 *   product-details  -- a product row with its full product page on amazon.com (instead of `product`)
 *   product-details-international -- the same on any other marketplace (residential IPs in that country)
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Blocked, Client } from "./client.ts";
import { MARKETPLACES, classifyUrl, pageProblem, parseBestsellers, parseProduct, parseSearch, productUrl, searchUrl, type Product, type SearchOpts } from "./amazon.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["asin", "url"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/amazon-product-scraper";
const EV_LIST = "product";
const EV_DETAILS = "product-details";
/** Outside amazon.com every product page needs a residential IP in that country (~0.5 MB each), so it costs more. */
const EV_DETAILS_INTL = "product-details-international";
const detailsEvent = (m: string) => (MARKETPLACES[m].country === "US" ? EV_DETAILS : EV_DETAILS_INTL);
/** Whole-currency price slices used to get past Amazon's page limit (about 7 pages per search). */
const PRICE_EDGES = [0, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 300, 500, 1000];
const PRICE_SCALE: Record<string, number> = { JPY: 150, INR: 80, MXN: 18, BRL: 5, TRY: 35, SEK: 10, PLN: 4, AED: 4, SAR: 4, GBP: 1, EUR: 1, USD: 1, CAD: 1.4, AUD: 1.5, SGD: 1.3 };

interface Input {
  keywords?: string[];
  startUrls?: (string | { url?: string })[];
  asins?: string[];
  marketplace?: string;
  sort?: string;
  minPrice?: number;
  maxPrice?: number;
  maxResultsPerSearch?: number;
  includeDetails?: boolean;
  maxResults?: number;
  maxConcurrency?: number;
  proxyConfiguration?: Record<string, unknown>;
}

type Source =
  | { kind: "search"; label: string; marketplace: string; opts: SearchOpts }
  | { kind: "bestsellers"; label: string; marketplace: string; url: string }
  | { kind: "product"; label: string; marketplace: string; asin: string };

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const mkt = (input.marketplace ?? "US").toUpperCase();
  if (!MARKETPLACES[mkt]) throw new Error(`Unknown marketplace "${input.marketplace}". Use one of: ${Object.keys(MARKETPLACES).join(", ")}.`);
  const sort = input.sort && input.sort !== "featured" ? input.sort : undefined;
  const minPrice = input.minPrice || undefined, maxPrice = input.maxPrice || undefined;

  const sources: Source[] = [];
  for (const k of input.keywords ?? []) if (k.trim()) sources.push({ kind: "search", label: k.trim(), marketplace: mkt, opts: { keywords: k.trim(), sort, minPrice, maxPrice } });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const t = classifyUrl(raw);
    if (!t) log.warning(`Not an Amazon product, search, category or Best Sellers link, skipped: ${raw}`);
    else if (t.type === "product") sources.push({ kind: "product", label: raw, marketplace: t.marketplace, asin: t.asin });
    else if (t.type === "bestsellers") sources.push({ kind: "bestsellers", label: raw, marketplace: t.marketplace, url: t.url });
    else sources.push({ kind: "search", label: raw, marketplace: t.marketplace, opts: { url: t.url, sort, minPrice, maxPrice } });
  }
  for (const a of input.asins ?? []) {
    const asin = a.trim().toUpperCase();
    if (/^[A-Z0-9]{10}$/.test(asin)) sources.push({ kind: "product", label: asin, marketplace: mkt, asin });
    else if (asin) log.warning(`Not an ASIN (10 letters and digits), skipped: ${a}`);
  }
  if (!sources.length) throw new Error("Add search keywords (e.g. wireless earbuds), Amazon links (search, category, Best Sellers or product pages), or ASINs.");

  const perSearch = Math.max(1, Math.min(10_000, Math.floor(input.maxResultsPerSearch ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? false;
  const workers = Math.max(1, Math.min(30, Math.floor(input.maxConcurrency ?? 10)));

  // Proxies. amazon.com: Apify datacenter IPs first, then US residential. Other marketplaces: residential IPs
  // in that country, because Amazon hides or converts prices for visitors it can't deliver to.
  const custom = input.proxyConfiguration as { useApifyProxy?: boolean; apifyProxyGroups?: string[]; apifyProxyCountry?: string; proxyUrls?: string[] } | undefined;
  const ownProxies = custom && (custom.useApifyProxy === false || custom.proxyUrls?.length);
  const userGroups = custom?.apifyProxyGroups ?? [];
  const resCache = new Map<string, Awaited<ReturnType<typeof Actor.createProxyConfiguration>>>();
  async function residential(m: string) {
    if (ownProxies) return Actor.createProxyConfiguration(custom as any);
    if (!resCache.has(m)) resCache.set(m, await Actor.createProxyConfiguration({ groups: userGroups.length ? userGroups : ["RESIDENTIAL"], countryCode: custom?.apifyProxyCountry || MARKETPLACES[m].country }));
    return resCache.get(m)!;
  }
  const datacenter = ownProxies || userGroups.some((g) => g !== "RESIDENTIAL") ? undefined : await Actor.createProxyConfiguration({ useApifyProxy: true }).catch(() => undefined);

  const clients: Client[] = [];
  async function newClient(m: string) {
    const p = await residential(m);
    const c = datacenter && MARKETPLACES[m].country === "US" && !custom?.apifyProxyCountry
      ? new Client({ proxyUrl: (sid) => datacenter.newUrl(sid), fallbackProxyUrl: p ? (sid) => p.newUrl(sid) : undefined, fallbackAfter: 3, maxAttempts: 8, timeoutMs: 40_000, log: (x) => log.debug(x) })
      : new Client({ proxyUrl: p ? (sid) => p.newUrl(sid) : undefined, maxAttempts: 8, timeoutMs: 40_000, log: (x) => log.debug(x) });
    clients.push(c);
    return c;
  }
  const listClient = newClient, productClient = newClient;

  const getHtml = <T>(c: Client, url: string, parse: (html: string) => T | null, what: string) =>
    c.fetch(url, { headers: { cookie: `i18n-prefs=${MARKETPLACES[classifyUrl(url)?.marketplace ?? mkt].currency}` } }, (status, body) => {
      const problem = pageProblem(status, body);
      if (problem === "not-found") return { gone: "not found" };
      if (problem) return { retry: `bot check on ${what}` };
      const v = parse(body);
      return v ? { ok: v } : { retry: `no ${what} on the page` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failedProducts = 0, notFound = 0;
  const reserved: Record<string, number> = { [EV_LIST]: 0, [EV_DETAILS]: 0, [EV_DETAILS_INTL]: 0 };
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** How many of `n` rows we may still deliver (run cap and the user's spending limit). Reserved before any await. */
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
    const { full, basic, free } = splitByDetails(rows, (r) => !!r.title);
    await push(full, event);
    reserved[event] -= basic.length + free.length;
    reserved[EV_LIST] += basic.length;
    await push(basic, EV_LIST);
    if (free.length) await Actor.pushData(free);
  }

  // A small pool for product pages, shared by every source.
  let active = 0;
  const waiting: (() => void)[] = [];
  async function slot<T>(f: () => Promise<T>): Promise<T> {
    if (active >= workers) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await f();
    } finally {
      active--;
      waiting.shift()?.();
    }
  }
  const productClients = new Map<string, Client[]>();
  async function fetchProduct(m: string, asin: string): Promise<Product | null | { error: string }> {
    return slot(async () => {
      const pool = productClients.get(m) ?? [];
      productClients.set(m, pool);
      const c = pool.pop() ?? (await productClient(m));
      try {
        return await getHtml(c, productUrl(MARKETPLACES[m].host, asin), (h) => parseProduct(h, MARKETPLACES[m].host, asin), "product");
      } catch (err) {
        return { error: err instanceof Blocked ? "Amazon kept showing a bot check; try again later" : err instanceof Error ? err.message : String(err) };
      } finally {
        pool.push(c);
      }
    });
  }

  const seen = new Set<string>();
  const now = () => new Date().toISOString();

  /** List rows (search or Best Sellers): with details, each gets its product page and is charged as product-details. */
  async function deliverList(list: Record<string, unknown>[], m: string) {
    const rows = list.map((r) => ({ ...r, currency: MARKETPLACES[m].currency }));
    if (!details) {
      const k = reserve(rows.length, EV_LIST);
      await push(rows.slice(0, k).map((r) => ({ ...r, scrapedAt: now() })), EV_LIST);
      return k;
    }
    const ev = detailsEvent(m);
    const k = reserve(rows.length, ev);
    const full = await Promise.all(
      rows.slice(0, k).map(async (r) => {
        const p = await fetchProduct(m, r.asin as string);
        if (p && !("error" in p)) return { ...r, ...p, position: r.position, rank: r.rank, detailsError: null, scrapedAt: now() };
        if (!p) notFound++;
        else failedProducts++;
        return { ...r, detailsError: p ? p.error : "product page not found", scrapedAt: now() };
      }),
    );
    await pushDetailed(full, ev);
    return k;
  }

  const summary: Record<string, unknown>[] = [];

  async function runSearch(s: Extract<Source, { kind: "search" }>) {
    const host = MARKETPLACES[s.marketplace].host;
    const c = await listClient(s.marketplace);
    let got = 0, pages = 0;
    let total: string | null = null;
    async function pass(opts: SearchOpts, slice?: string): Promise<{ hitEnd: boolean; full: boolean }> {
      for (let page = 1; page <= 20 && got < perSearch && !done(); page++) {
        let p;
        try {
          p = await getHtml(c, searchUrl(host, opts, page), (h) => parseSearch(h, host), "search results");
        } catch (err) {
          log.warning(`"${s.label}"${slice ? ` (${slice})` : ""} page ${page}: ${err instanceof Error ? err.message : err}`);
          return { hitEnd: false, full: false };
        }
        if (!p) return { hitEnd: false, full: false };
        pages++;
        total ??= p.totalText;
        // Amazon sometimes lists the same product twice on a page.
        const onPage = new Set<string>();
        const fresh = p.items.filter((it) => !seen.has(`${s.marketplace}:${it.asin}`) && !onPage.has(it.asin) && onPage.add(it.asin)).slice(0, perSearch - got);
        for (const it of fresh) seen.add(`${s.marketplace}:${it.asin}`);
        const k = await deliverList(fresh.map((it) => ({ ...it, position: got + it.position, page, source: "search", searchQuery: s.label, priceSlice: slice ?? null, marketplace: s.marketplace })), s.marketplace);
        got += k;
        if (k < fresh.length) return { hitEnd: false, full: true };
        if (!p.hasNext) return { hitEnd: page >= 5, full: false };
      }
      return { hitEnd: false, full: got >= perSearch };
    }
    const first = await pass(s.opts);
    // Amazon stops at about 7 pages. For bigger asks, go again by price slices (each slice has its own 7 pages).
    if (first.hitEnd && got < perSearch && !done() && s.opts.minPrice == null && s.opts.maxPrice == null) {
      const scale = PRICE_SCALE[MARKETPLACES[s.marketplace].currency] ?? 1;
      const edges = PRICE_EDGES.map((e) => Math.round(e * scale));
      log.info(`"${s.label}": Amazon stopped after ${pages} pages with ${got} products; continuing by price range.`);
      for (let i = 0; i < edges.length && got < perSearch && !done(); i++) {
        const lo = edges[i], hi = edges[i + 1];
        await pass({ ...s.opts, minPrice: lo || undefined, maxPrice: hi }, hi ? `${lo}-${hi}` : `${lo}+`);
      }
    }
    summary.push({ source: s.label, type: "search", products: got, pages, amazonTotal: total });
    log.info(`"${s.label}": ${got} products from ${pages} pages.`);
  }

  async function runBestsellers(s: Extract<Source, { kind: "bestsellers" }>) {
    const host = MARKETPLACES[s.marketplace].host;
    const c = await listClient(s.marketplace);
    let got = 0;
    let category: string | null = null;
    for (let pg = 1; pg <= 2 && got < perSearch && !done(); pg++) {
      const u = new URL(s.url);
      if (pg > 1) u.searchParams.set("pg", String(pg));
      let p;
      try {
        p = await getHtml(c, u.toString(), (h) => parseBestsellers(h, host), "Best Sellers list");
      } catch (err) {
        log.warning(`${s.label} page ${pg}: ${err instanceof Error ? err.message : err}`);
        break;
      }
      if (!p) break;
      category ??= p.category;
      // Amazon draws the first 30 and loads the rest as you scroll: those come from their product pages.
      const drawn = p.items.map((it) => ({ ...it, source: "bestsellers", bestsellersCategory: p.category, searchQuery: s.label, marketplace: s.marketplace }));
      const rest = p.missing.map((x) => ({ asin: x.asin, rank: x.rank, url: productUrl(host, x.asin), source: "bestsellers", bestsellersCategory: p.category, searchQuery: s.label, marketplace: s.marketplace, title: null as string | null }));
      const all = [...drawn, ...rest].sort((a, b) => (a.rank || 999) - (b.rank || 999)).filter((r) => !seen.has(`${s.marketplace}:${r.asin}`)).slice(0, perSearch - got);
      for (const r of all) seen.add(`${s.marketplace}:${r.asin}`);
      if (details) got += await deliverList(all, s.marketplace);
      else {
        // Without details, fill the not-yet-drawn ones from their product pages (charged as list rows).
        const filled = await Promise.all(
          all.map(async (r) => {
            if (r.title) return r;
            // Outside the US a product page costs as much as full details, so those wait for includeDetails.
            if (MARKETPLACES[s.marketplace].country !== "US") return null;
            const pr = await fetchProduct(s.marketplace, r.asin);
            if (pr && !("error" in pr)) return { ...r, title: pr.title, image: pr.images[0] ?? null, price: pr.price, priceText: pr.priceText, rating: pr.rating, reviewsCount: pr.reviewsCount };
            return r.title ? r : null;
          }),
        );
        got += await deliverList(filled.filter((x): x is NonNullable<typeof x> => !!x), s.marketplace);
      }
      if (!p.hasNext) break;
    }
    summary.push({ source: s.label, type: "bestsellers", category, products: got });
    log.info(`${category ?? s.label}: ${got} Best Sellers.`);
  }

  async function runProducts(list: Extract<Source, { kind: "product" }>[]) {
    await Promise.all(
      list.map(async (s) => {
        if (done() || seen.has(`${s.marketplace}:${s.asin}`)) return;
        seen.add(`${s.marketplace}:${s.asin}`);
        const p = await fetchProduct(s.marketplace, s.asin);
        if (!p || "error" in p) {
          if (!p) notFound++;
          else failedProducts++;
          // Missing or blocked products are free rows.
          await Actor.pushData({ asin: s.asin, url: productUrl(MARKETPLACES[s.marketplace].host, s.asin), marketplace: s.marketplace, source: "product", searchQuery: s.label, detailsError: p ? p.error : "product page not found", scrapedAt: now() });
          return;
        }
        const ev = detailsEvent(s.marketplace);
        if (!reserve(1, ev)) return;
        await push([{ ...p, source: "product", searchQuery: s.label, marketplace: s.marketplace, detailsError: null, scrapedAt: now() }], ev);
      }),
    );
  }

  const lists = sources.filter((s) => s.kind !== "product");
  const products = sources.filter((s): s is Extract<Source, { kind: "product" }> => s.kind === "product");
  const listWorkers = Math.max(1, Math.min(4, lists.length));
  const queue = [...lists];
  await Promise.all([
    runProducts(products),
    ...Array.from({ length: listWorkers }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) {
        if (s.kind === "search") await runSearch(s);
        else if (s.kind === "bestsellers") await runBestsellers(s);
        await Actor.setStatusMessage(`${delivered} products so far, ${queue.length} searches to go.`);
      }
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", {
    products: delivered,
    productPagesFailed: failedProducts,
    productsNotFound: notFound,
    sources: summary,
    requests,
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    residentialFallbacks: clients.reduce((n, c) => n + c.fallbacks, 0),
    megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10,
    stoppedBecause,
    finishedAt: now(),
  });
  log.info(`Done. ${delivered} products (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && (failedProducts || lists.length)) throw new Error("No products could be collected. Amazon may be showing bot checks to these IPs; try again, or check the links.");
  await Actor.exit(delivered > 0 ? `${delivered} products. ${REVIEW_ASK}` : "No products found.");
}
