/**
 * Apify Actor entry point -- "Zillow Scraper".
 *
 * Homes for sale, for rent and recently sold from Zillow, for any place you'd
 * type into Zillow's search box or any Zillow search link. Uses Zillow's own
 * map search (up to 500 homes per answer) and splits the map into smaller
 * areas when a search has more, so it isn't stuck at Zillow's 20-page list.
 * Optional property pages add the description, price history, facts, photos
 * and listing agent. Residential US IPs; bot walls are never solved, the
 * request is just repeated from another IP.
 *
 * MONETIZATION: pay-per-event.
 *   home          -- a home (or apartment building) from a search
 *   home-details  -- a home with its property page (instead of `home`)
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Blocked, Client } from "./client.ts";
import { API, apiBody, classifyUrl, cleanLinkFilters, filterState, isBlocked, parseApi, parseDetails, parseSearchPage, placeUrl, quarters, queryFromLink, ZILLOW, type Bounds, type Filters, type Home, type ListingType, type QueryState } from "./zillow.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["zpid"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/zillow-scraper";
const EV_HOME = "home";
const EV_DETAILS = "home-details";
/** One answer holds at most ~500 homes; near that, the area is split in four. */
const SPLIT_AT = 480;
const MAX_DEPTH = 8;

interface Input {
  locations?: string[];
  startUrls?: (string | { url?: string })[];
  zpids?: string[];
  listingType?: ListingType;
  minPrice?: number;
  maxPrice?: number;
  minBeds?: number;
  minBaths?: number;
  homeTypes?: string[];
  daysOnZillow?: string;
  sort?: string;
  maxItemsPerSearch?: number;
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
  const filters: Filters = {
    listingType: input.listingType ?? "forSale",
    minPrice: input.minPrice || undefined,
    maxPrice: input.maxPrice || undefined,
    minBeds: input.minBeds || undefined,
    minBaths: input.minBaths || undefined,
    homeTypes: input.homeTypes?.length ? input.homeTypes : undefined,
    daysOnZillow: input.daysOnZillow && input.daysOnZillow !== "any" ? input.daysOnZillow : undefined,
    sort: input.sort,
  };

  const searches: { label: string; place?: string; link?: string }[] = [];
  const homeUrls: { label: string; url: string }[] = [];
  for (const l of input.locations ?? []) if (l.trim()) searches.push({ label: l.trim(), place: l.trim() });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const t = classifyUrl(raw);
    if (!t) log.warning(`Not a Zillow link, skipped: ${raw}`);
    else if (t.type === "home") homeUrls.push({ label: raw, url: t.url });
    else searches.push({ label: raw, link: t.url });
  }
  for (const z of input.zpids ?? []) {
    const id = String(z).trim();
    if (/^\d+$/.test(id)) homeUrls.push({ label: id, url: `${ZILLOW}/homedetails/${id}_zpid/` });
    else if (id) log.warning(`Not a Zillow property id (zpid), skipped: ${z}`);
  }
  if (!searches.length && !homeUrls.length) throw new Error('Add a location (e.g. "Austin, TX" or a zip code), a Zillow search link, or Zillow home links / zpids.');

  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxItemsPerSearch ?? 500)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? false;
  const workers = Math.max(1, Math.min(20, Math.floor(input.maxConcurrency ?? 8)));

  // Zillow refuses datacenter IPs, so residential US IPs are the default.
  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, maxAttempts: 8, timeoutMs: 40_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const getPage = <T>(c: Client, url: string, parse: (html: string) => T | null, what: string) =>
    c.fetch(url, { headers: { accept: "text/html,application/xhtml+xml" } }, (status, body) => {
      if (status === 404) return { gone: "not found" };
      if (isBlocked(status, body)) return { retry: `bot wall on ${what}` };
      const v = parse(body);
      return v ? { ok: v } : { retry: `no ${what} on the page` };
    });
  const search = (c: Client, q: QueryState, fs: Record<string, unknown>) =>
    c.fetch(API, { method: "PUT", body: apiBody(q, fs), headers: { "content-type": "application/json", accept: "*/*", origin: ZILLOW, referer: `${ZILLOW}/` } }, (status, body) => {
      if (isBlocked(status, body)) return { retry: "bot wall on search" };
      const p = parseApi(body);
      return p ? { ok: p } : { retry: `no search answer (HTTP ${status})` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, detailFailures = 0, notFound = 0;
  const reserved: Record<string, number> = { [EV_HOME]: 0, [EV_DETAILS]: 0 };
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
    const { full, basic, free } = splitByDetails(rows);
    await push(full, event);
    reserved[event] -= basic.length + free.length;
    reserved[EV_HOME] += basic.length;
    await push(basic, EV_HOME);
    if (free.length) await Actor.pushData(free);
  }

  // A small pool for property pages, shared by every search.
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
  const pagePool: Client[] = [];
  const fetchDetails = (url: string) =>
    slot(async () => {
      const c = pagePool.pop() ?? newClient();
      try {
        return await getPage(c, url, parseDetails, "property page");
      } catch (err) {
        return { error: err instanceof Blocked ? "Zillow kept showing a bot check; try again later" : err instanceof Error ? err.message : String(err) };
      } finally {
        pagePool.push(c);
      }
    });

  const now = () => new Date().toISOString();
  const seen = new Set<string>();

  async function deliver(homes: Home[], label: string, got: { n: number }) {
    const fresh = homes.filter((h) => {
      const key = h.zpid ?? h.url ?? `${h.latitude},${h.longitude}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, Math.max(0, perSearch - got.n));
    if (!fresh.length) return;
    // Apartment buildings have no single property page; they stay plain rows.
    const withPage = details ? fresh.filter((h) => !h.isBuilding && h.url?.includes("/homedetails/")) : [];
    const plain = details ? fresh.filter((h) => !withPage.includes(h)) : fresh;
    const kp = reserve(plain.length, EV_HOME);
    const kd = reserve(withPage.length, EV_DETAILS);
    got.n += kp + kd;
    const ctx = { searchQuery: label };
    await push(plain.slice(0, kp).map((h) => ({ ...h, ...ctx, detailsError: null, scrapedAt: now() })), EV_HOME);
    if (kd) {
      const rows = await Promise.all(
        withPage.slice(0, kd).map(async (h) => {
          const d = await fetchDetails(h.url!);
          if (d && !("error" in d)) {
            const { home, ...rest } = d;
            return { ...h, ...Object.fromEntries(Object.entries(home).filter(([, v]) => v != null && v !== "")), ...rest, zestimate: rest.zestimate ?? h.zestimate, rentZestimate: rest.rentZestimate ?? h.rentZestimate, ...ctx, detailsError: null, scrapedAt: now() };
          }
          if (!d) notFound++;
          else detailFailures++;
          return { ...h, ...ctx, detailsError: d ? d.error : "property page not found", scrapedAt: now() };
        }),
      );
      await pushDetailed(rows, EV_DETAILS);
    }
  }

  const summary: Record<string, unknown>[] = [];

  async function runSearch(s: { label: string; place?: string; link?: string }) {
    const c = newClient();
    let q: QueryState | null = s.link ? queryFromLink(s.link) : null;
    let fs = filterState(filters);
    try {
      if (!q) {
        const page = await getPage(c, s.place ? placeUrl(s.place) : s.link!, parseSearchPage, "search page");
        if (!page) throw new Error("Zillow doesn't know this place");
        q = page.query;
      }
    } catch (err) {
      log.warning(`"${s.label}": ${err instanceof Error ? err.message : err}`);
      summary.push({ source: s.label, homes: 0, error: "place not found or blocked" });
      return;
    }
    // A link keeps its own filters (rentals, sold, price...): the input's filters are for typed places.
    if (s.link && q.filterState) fs = cleanLinkFilters(q.filterState);
    const got = { n: 0 };
    let calls = 0, splits = 0;
    let total: number | null = null;
    async function area(b: Bounds, depth: number): Promise<void> {
      if (got.n >= perSearch || done()) return;
      let p;
      try {
        p = await search(c, { ...q!, mapBounds: b }, fs);
      } catch (err) {
        log.warning(`"${s.label}": ${err instanceof Error ? err.message : err}`);
        return;
      }
      calls++;
      if (depth === 0) total = p?.total ?? null;
      if (!p) return;
      if (p.homes.length >= SPLIT_AT && depth < MAX_DEPTH && got.n + p.homes.length < perSearch) {
        splits++;
        for (const sub of quarters(b)) await area(sub, depth + 1);
        return;
      }
      await deliver(p.homes, s.label, got);
    }
    await area(q.mapBounds, 0);
    summary.push({ source: s.label, homes: got.n, zillowTotal: total, apiCalls: calls, areaSplits: splits });
    log.info(`"${s.label}": ${got.n} homes (Zillow shows ${total ?? "?"}), ${calls} searches.`);
    await Actor.setStatusMessage(`${delivered} homes so far.`);
  }

  async function runHomes() {
    await Promise.all(
      homeUrls.map(async (h) => {
        if (done()) return;
        const d = await fetchDetails(h.url);
        if (!d || "error" in d) {
          if (!d) notFound++;
          else detailFailures++;
          await Actor.pushData({ url: h.url, searchQuery: h.label, detailsError: d ? d.error : "property page not found", scrapedAt: now() });
          return;
        }
        const { home, ...rest } = d;
        if (seen.has(home.zpid ?? h.url)) return;
        seen.add(home.zpid ?? h.url);
        if (!reserve(1, EV_DETAILS)) return;
        await push([{ ...home, ...rest, searchQuery: h.label, detailsError: null, scrapedAt: now() }], EV_DETAILS);
      }),
    );
  }

  const queue = [...searches];
  await Promise.all([
    runHomes(),
    ...Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) await runSearch(s);
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", {
    homes: delivered,
    propertyPagesFailed: detailFailures,
    propertyPagesNotFound: notFound,
    searches: summary,
    requests,
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10,
    stoppedBecause,
    finishedAt: now(),
  });
  log.info(`Done. ${delivered} homes (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && (searches.length || detailFailures)) throw new Error("No homes could be collected. Check the places or links, or try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} homes. ${REVIEW_ASK}` : "No homes found.");
}
