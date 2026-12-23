/**
 * Apify Actor entry point -- "Vinted Scraper".
 *
 * Second-hand listings from Vinted's 23 country sites: search by keywords or
 * paste catalog links (with Vinted's own filters), get title, brand, size,
 * condition, price, price with buyer fee, favourites, photos and seller.
 * Vinted stops at 960 results per search; above that the Actor continues
 * through price ranges. Optional item pages add the description, colour,
 * category, upload time, availability and seller rating. Residential IPs in
 * the site's country; bot checks are never solved, only retried elsewhere.
 *
 * MONETIZATION: pay-per-event.
 *   item          -- a listing from a search
 *   item-details  -- a listing with its item page (instead of `item`)
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Blocked, Client } from "./client.ts";
import { SITES, catalogUrl, classifyUrl, isBlocked, parseCatalog, parseItem, type Listing, type Search } from "./vinted.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["id"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/vinted-scraper";
const EV_ITEM = "item";
const EV_DETAILS = "item-details";
const PRICE_EDGES = [0, 3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 250, 500];
const PRICE_SCALE: Record<string, number> = { PLN: 4, CZK: 25, SEK: 11, DKK: 7, RON: 5, HUF: 400 };

interface Input {
  searches?: string[];
  startUrls?: (string | { url?: string })[];
  country?: string;
  sort?: string;
  minPrice?: number;
  maxPrice?: number;
  conditions?: string[];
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
  const country = (input.country ?? "FR").toUpperCase();
  if (!SITES[country]) throw new Error(`Unknown country "${input.country}". Use one of: ${Object.keys(SITES).join(", ")}.`);
  const base: Search = { sort: input.sort && input.sort !== "relevance" ? input.sort : undefined, minPrice: input.minPrice || undefined, maxPrice: input.maxPrice || undefined, conditions: input.conditions };

  const searches: { label: string; site: string; search: Search }[] = [];
  const itemLinks: { label: string; site: string; url: string; id: string }[] = [];
  for (const q of input.searches ?? []) if (q.trim()) searches.push({ label: q.trim(), site: country, search: { ...base, text: q.trim() } });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const t = classifyUrl(raw);
    if (!t) log.warning(`Not a Vinted catalog or item link, skipped: ${raw}`);
    else if (t.type === "item") itemLinks.push({ label: raw, site: t.site, url: t.url, id: t.id });
    else searches.push({ label: raw, site: t.site, search: { url: t.url } });
  }
  if (!searches.length && !itemLinks.length) throw new Error('Add a search (e.g. "nike air max") or Vinted links (catalog searches or items).');

  const perSearch = Math.max(1, Math.min(100_000, Math.floor(input.maxItemsPerSearch ?? 500)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? false;
  const workers = Math.max(1, Math.min(20, Math.floor(input.maxConcurrency ?? 8)));

  // Residential IPs in each site's country (Vinted sites refuse most datacenter IPs).
  const custom = input.proxyConfiguration as { useApifyProxy?: boolean; apifyProxyGroups?: string[]; apifyProxyCountry?: string; proxyUrls?: string[] } | undefined;
  const ownProxies = custom && (custom.useApifyProxy === false || custom.proxyUrls?.length);
  const proxies = new Map<string, Awaited<ReturnType<typeof Actor.createProxyConfiguration>>>();
  async function proxyFor(site: string) {
    if (ownProxies) return Actor.createProxyConfiguration(custom as any);
    if (!proxies.has(site)) proxies.set(site, await Actor.createProxyConfiguration({ groups: custom?.apifyProxyGroups?.length ? custom.apifyProxyGroups : ["RESIDENTIAL"], countryCode: custom?.apifyProxyCountry || SITES[site].country }));
    return proxies.get(site)!;
  }
  const clients: Client[] = [];
  async function newClient(site: string) {
    const p = await proxyFor(site);
    const c = new Client({ proxyUrl: p ? (sid) => p.newUrl(sid) : undefined, maxAttempts: 8, timeoutMs: 45_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  }
  const getPage = <T>(c: Client, url: string, parse: (html: string) => T | null, what: string) =>
    c.fetch(url, {}, (status, body) => {
      if (status === 404 || status === 410) return { gone: "not found" };
      if (isBlocked(status, body)) return { retry: `bot check on ${what}` };
      const v = parse(body);
      return v ? { ok: v } : { retry: `no ${what} data on the page` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, detailFailures = 0;
  const reserved: Record<string, number> = { [EV_ITEM]: 0, [EV_DETAILS]: 0 };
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
    reserved[EV_ITEM] += basic.length;
    await push(basic, EV_ITEM);
    if (free.length) await Actor.pushData(free);
  }

  // Item pages: a shared pool per country.
  let active = 0;
  const waiting: (() => void)[] = [];
  const pools = new Map<string, Client[]>();
  async function fetchItem(site: string, url: string) {
    if (active >= workers) await new Promise<void>((r) => waiting.push(r));
    active++;
    const pool = pools.get(site) ?? [];
    pools.set(site, pool);
    const c = pool.pop() ?? (await newClient(site));
    try {
      return await getPage(c, url, parseItem, "item page");
    } catch (err) {
      return { error: err instanceof Blocked ? "Vinted kept showing a bot check; try again later" : err instanceof Error ? err.message : String(err) };
    } finally {
      pool.push(c);
      active--;
      waiting.shift()?.();
    }
  }

  const seen = new Set<string>();
  const now = () => new Date().toISOString();

  async function deliver(list: Listing[], s: { label: string; site: string }, got: { n: number }, extra: Record<string, unknown>) {
    const fresh = list.filter((it) => !seen.has(it.id) && (seen.add(it.id), true)).slice(0, Math.max(0, perSearch - got.n));
    if (!fresh.length) return 0;
    const ctx = { country: s.site, searchQuery: s.label, ...extra };
    if (!details) {
      const k = reserve(fresh.length, EV_ITEM);
      got.n += k;
      await push(fresh.slice(0, k).map((it) => ({ ...it, ...ctx, scrapedAt: now() })), EV_ITEM);
      return k;
    }
    const k = reserve(fresh.length, EV_DETAILS);
    got.n += k;
    const rows = await Promise.all(
      fresh.slice(0, k).map(async (it) => {
        const d = await fetchItem(s.site, it.url);
        if (d && !("error" in d)) {
          const { id, photos, ...rest } = d;
          return { ...it, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null)), photos: photos.length ? photos : it.photos, ...ctx, detailsError: null, scrapedAt: now() };
        }
        detailFailures++;
        return { ...it, ...ctx, detailsError: d ? d.error : "item no longer exists", scrapedAt: now() };
      }),
    );
    await pushDetailed(rows, EV_DETAILS);
    return k;
  }

  const summary: Record<string, unknown>[] = [];

  async function runSearch(s: { label: string; site: string; search: Search }) {
    const host = SITES[s.site].host;
    const c = await newClient(s.site);
    const got = { n: 0 };
    let pages = 0;
    let total: number | null = null;
    async function pass(search: Search, slice?: string): Promise<boolean> {
      let hitEnd = false;
      for (let page = 1; got.n < perSearch && !done(); page++) {
        let p;
        try {
          p = await getPage(c, catalogUrl(host, search, page), (h) => parseCatalog(h, host), "search");
        } catch (err) {
          log.warning(`"${s.label}"${slice ? ` (${slice})` : ""} page ${page}: ${err instanceof Error ? err.message : err}`);
          return false;
        }
        if (!p) return false;
        pages++;
        if (!slice) total ??= p.totalItems;
        await deliver(p.items, s, got, { page, priceSlice: slice ?? null });
        const last = p.totalPages ?? page;
        if (page >= last || !p.items.length) {
          hitEnd = (p.totalItems ?? 0) >= 960 && page >= 10;
          break;
        }
      }
      return hitEnd;
    }
    const capped = await pass(s.search);
    // Vinted shows at most 960 results; continue by price ranges for more.
    if (capped && got.n < perSearch && !done() && s.search.minPrice == null && s.search.maxPrice == null) {
      const scale = PRICE_SCALE[SITES[s.site].currency] ?? 1;
      const edges = PRICE_EDGES.map((e) => Math.round(e * scale));
      log.info(`"${s.label}": Vinted stops at 960 results; continuing by price range.`);
      for (let i = 0; i < edges.length && got.n < perSearch && !done(); i++) {
        const lo = edges[i], hi = edges[i + 1];
        await pass({ ...s.search, minPrice: lo || undefined, maxPrice: hi }, hi ? `${lo}-${hi}` : `${lo}+`);
      }
    }
    summary.push({ source: s.label, country: s.site, items: got.n, vintedTotal: total, pages });
    log.info(`"${s.label}" (${s.site}): ${got.n} items from ${pages} pages.`);
    await Actor.setStatusMessage(`${delivered} items so far.`);
  }

  async function runItems() {
    await Promise.all(
      itemLinks.map(async (l) => {
        if (done() || seen.has(l.id)) return;
        seen.add(l.id);
        const d = await fetchItem(l.site, l.url);
        if (!d || "error" in d) {
          detailFailures++;
          await Actor.pushData({ id: l.id, url: l.url, country: l.site, searchQuery: l.label, detailsError: d ? d.error : "item no longer exists", scrapedAt: now() });
          return;
        }
        if (!reserve(1, EV_DETAILS)) return;
        await push([{ ...d, url: l.url, image: d.photos[0] ?? null, country: l.site, searchQuery: l.label, detailsError: null, scrapedAt: now() }], EV_DETAILS);
      }),
    );
  }

  const queue = [...searches];
  await Promise.all([
    runItems(),
    ...Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) await runSearch(s);
    }),
  ]);

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", {
    items: delivered,
    itemPagesFailed: detailFailures,
    searches: summary,
    requests,
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10,
    stoppedBecause,
    finishedAt: now(),
  });
  log.info(`Done. ${delivered} items (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && searches.length && summary.every((s) => !s.pages)) throw new Error("No items could be collected. Vinted may be showing bot checks; try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} items. ${REVIEW_ASK}` : "No items found.");
}
