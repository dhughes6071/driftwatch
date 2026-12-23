/**
 * Apify Actor entry point -- "Airbnb Scraper".
 *
 * Listings from Airbnb searches (a place name or a search link) with price for
 * your dates and guests, rating, reviews count, bedrooms, beds, baths, badges,
 * coordinates and photos. Optionally the full listing page too: description,
 * amenities, house rules, sub-ratings, review highlights and host. Searches
 * past Airbnb's 270-result cap are split into price ranges.
 *
 * MONETIZATION: pay-per-event, `listing` per search row, `listing-details`
 * per row that includes the listing page (charged instead of `listing`).
 */
import { Actor, log } from "apify";
import { splitByDetails } from "./charge.ts";
import { Client } from "./client.ts";
import { isSearchUrl, listingId, parseListing, parseSearch, roomUrl, searchUrl, type SearchListing, type SearchOptions } from "./airbnb.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["id"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/airbnb-scraper";
const SEARCH_WORKERS = 3;
const DETAIL_WORKERS = 8;
const RANGE_WORKERS = 4;
const PAGE_CAP = 15; // Airbnb shows at most 15 pages (270 listings) per search.
const BUCKETS = [50, 80, 110, 150, 200, 275, 375, 500, 750, 1000, 1500];

interface Input {
  locations?: string[];
  startUrls?: (string | { url?: string })[];
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  infants?: number;
  pets?: number;
  priceMin?: number;
  priceMax?: number;
  roomType?: string;
  minBedrooms?: number;
  minBeds?: number;
  minBathrooms?: number;
  currency?: string;
  maxListingsPerSearch?: number;
  includeDetails?: boolean;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

const ymd = /^\d{4}-\d{2}-\d{2}$/;

/** Price ranges to search instead of [min, max] when a search hits Airbnb's cap. */
function splitRange(min: number | undefined, max: number | undefined): [number | undefined, number | undefined][] {
  const lo = min ?? 0;
  if (max === undefined) {
    const pts = BUCKETS.filter((b) => b > lo);
    if (!pts.length) return [[lo, lo * 2], [lo * 2 + 1, undefined]];
    const out: [number | undefined, number | undefined][] = [];
    let a = lo;
    for (const b of pts) {
      out.push([a, b]);
      a = b + 1;
    }
    out.push([a, undefined]);
    return out;
  }
  if (max - lo < 2) return [];
  const mid = Math.floor((lo + max) / 2);
  return [[lo, mid], [mid + 1, max]];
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
  for (const [k, v] of [["checkIn", input.checkIn], ["checkOut", input.checkOut]] as const) if (v && !ymd.test(v)) throw new Error(`"${k}" must be a date like 2026-12-31.`);
  if (!!input.checkIn !== !!input.checkOut) throw new Error(`Give both "Check-in" and "Check-out", or neither.`);
  if (input.checkIn && input.checkOut && input.checkOut <= input.checkIn) throw new Error(`"Check-out" must be after "Check-in".`);

  const base: SearchOptions = {
    checkIn: input.checkIn || undefined,
    checkOut: input.checkOut || undefined,
    adults: input.adults || undefined,
    children: input.children || undefined,
    infants: input.infants || undefined,
    pets: input.pets || undefined,
    roomType: input.roomType && input.roomType !== "any" ? input.roomType : undefined,
    minBedrooms: input.minBedrooms || undefined,
    minBeds: input.minBeds || undefined,
    minBathrooms: input.minBathrooms || undefined,
    currency: (input.currency || "USD").toUpperCase(),
  };
  const searches: { label: string; opts: SearchOptions }[] = [];
  const rooms: string[] = [];
  for (const l of input.locations ?? []) if (l.trim()) searches.push({ label: l.trim(), opts: { ...base, location: l.trim() } });
  for (const s of input.startUrls ?? []) {
    const raw = (typeof s === "string" ? s : s?.url ?? "").trim();
    if (!raw) continue;
    const id = listingId(raw);
    if (id) rooms.push(id);
    else if (isSearchUrl(raw)) searches.push({ label: raw, opts: { ...base, url: raw } });
    else log.warning(`Not an Airbnb search or listing link, skipped: ${raw}`);
  }
  if (!searches.length && !rooms.length) throw new Error("Add at least one location (e.g. Austin, TX) or an Airbnb search or listing link.");
  const perSearch = Math.max(1, Math.min(10_000, Math.floor(input.maxListingsPerSearch ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const details = input.includeDetails ?? false;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const getSearch = (c: Client, url: string) =>
    c.fetch(url, {}, (s, b) => {
      if (s === 200) {
        const p = parseSearch(b);
        return p ? { ok: p } : { retry: "no search data in page" };
      }
      if (s === 404) return { gone: "404" };
      return { retry: `HTTP ${s}` };
    });
  const getRoom = (c: Client, id: string) =>
    c.fetch(roomUrl(id, base), {}, (s, b, loc) => {
      if (s === 200) {
        const d = parseListing(b, id);
        return d ? { ok: d } : /StaysPdpSections/.test(b) ? { gone: "no listing data" } : { retry: "no listing data in page" };
      }
      // Removed or unlisted listings redirect to a search page or 404.
      if ((s >= 300 && s < 400) || s === 404 || s === 410) return { gone: `HTTP ${s} ${loc ?? ""}` };
      return { retry: `HTTP ${s}` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  const event = details ? "listing-details" : "listing";
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Reserve room (cap and charging limit) before awaiting: workers push at the same moment. */
  function reserve(n: number, ev: string): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(ev);
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k <= 0) return 0;
    delivered += k;
    return k;
  }
  async function push(rows: Record<string, unknown>[], ev: string) {
    if (!rows.length) return;
    const res = await Actor.pushData(rows, ev);
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  // Listing pages, fetched by a small pool shared by all searches.
  const detailClients = Array.from({ length: DETAIL_WORKERS }, newClient);
  let free = [...detailClients];
  const waiters: ((c: Client) => void)[] = [];
  const take = () => (free.length ? Promise.resolve(free.pop()!) : new Promise<Client>((r) => waiters.push(r)));
  const give = (c: Client) => (waiters.length ? waiters.shift()!(c) : free.push(c));
  let missing = 0;
  async function withDetails(rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
    return Promise.all(
      rows.map(async (row) => {
        const c = await take();
        try {
          const d = await getRoom(c, String(row.id));
          if (!d) {
            missing++;
            return { ...row, detailsError: "listing page not available" };
          }
          const { id: _i, url: _u, photos, rating, reviewsCount, ...rest } = d;
          return { ...row, ...rest, isSuperhost: !!row.isSuperhost || rest.host.isSuperhost, rating: row.rating ?? rating, reviewsCount: row.reviewsCount ?? reviewsCount, photos: (row.photos as string[] | undefined)?.length ? row.photos : photos.map((p) => p.url), photoTour: photos };
        } catch (err) {
          missing++;
          c.rotate();
          return { ...row, detailsError: err instanceof Error ? err.message : String(err) };
        } finally {
          give(c);
        }
      }),
    );
  }

  const seen = new Set<string>();
  const summary: Record<string, unknown>[] = [];
  const stamp = () => new Date().toISOString();

  async function deliver(listings: SearchListing[], label: string, want: number, got: { n: number }) {
    const fresh = listings.filter((l) => !seen.has(l.id)).slice(0, Math.max(0, want - got.n));
    const k = reserve(fresh.length, event);
    if (!k) return;
    // Count before awaiting: parallel ranges deliver at the same moment.
    got.n += k;
    for (const l of fresh.slice(0, k)) seen.add(l.id);
    let rows: Record<string, unknown>[] = fresh.slice(0, k).map((l) => ({ ...l, searchQuery: label, checkIn: base.checkIn ?? null, checkOut: base.checkOut ?? null, currency: base.currency, scrapedAt: stamp() }));
    if (details) rows = await withDetails(rows);
    // Listings whose page failed are charged as plain listings, not at the details price.
    const { full, basic } = splitByDetails(rows);
    await push(full, event);
    await push(basic, "listing");
  }

  async function one(c: Client, s: { label: string; opts: SearchOptions }) {
    const got = { n: 0 };
    let pages = 0, splits = 0;
    let totalLabel: string | null = null;
    const ranges: [number | undefined, number | undefined][] = [[input.priceMin ?? undefined, input.priceMax ?? undefined]];
    const more = () => got.n < perSearch && !done();

    async function range(cl: Client, lo: number | undefined, hi: number | undefined) {
      const opts = { ...s.opts, priceMin: lo, priceMax: hi };
      const first = await getSearch(cl, searchUrl(opts));
      pages++;
      if (!first) return;
      totalLabel ??= first.totalLabel;
      // A full set of pages means Airbnb is hiding more: search smaller price ranges instead.
      if (first.cursors.length >= PAGE_CAP && perSearch > 270 && got.n + 270 < perSearch) {
        const sub = splitRange(lo, hi);
        if (sub.length) {
          splits++;
          ranges.unshift(...sub);
          return;
        }
      }
      await deliver(first.listings, s.label, perSearch, got);
      for (const cur of first.cursors.slice(1)) {
        if (!more()) break;
        const p = await getSearch(cl, searchUrl({ ...opts, cursor: cur }));
        pages++;
        if (!p || !p.listings.length) break;
        await deliver(p.listings, s.label, perSearch, got);
      }
    }

    // Big searches read their price ranges in parallel.
    const lanes = perSearch > 270 ? RANGE_WORKERS : 1;
    let active = 0;
    await Promise.all(
      Array.from({ length: lanes }, async (_, i) => {
        const cl = i === 0 ? c : newClient();
        while (more()) {
          const r = ranges.shift();
          if (!r) {
            if (!active) break;
            await new Promise((res) => setTimeout(res, 200));
            continue;
          }
          active++;
          try {
            await range(cl, r[0], r[1]);
          } finally {
            active--;
          }
        }
      }),
    );
    summary.push({ search: s.label, listings: got.n, pages, priceSplits: splits, airbnbTotal: totalLabel });
    log.info(`${s.label}: ${got.n} listings from ${pages} pages${splits ? ` (${splits} price splits)` : ""}.`);
  }

  const queue = [...searches];
  await Promise.all(
    Array.from({ length: Math.min(SEARCH_WORKERS, queue.length) }, async () => {
      const c = newClient();
      for (let s = queue.shift(); s; s = queue.shift()) {
        if (done()) break;
        try {
          await one(c, s);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${s.label}: ${msg}`);
          summary.push({ search: s.label, error: msg });
          c.rotate();
        }
      }
    }),
  );

  // Listing links: always with the listing page, charged as `listing-details`.
  const ids = [...new Set(rooms)].filter((id) => !seen.has(id));
  let roomsDone = 0;
  await Promise.all(
    ids.map(async (id) => {
      if (done()) return;
      const c = await take();
      try {
        const d = await getRoom(c, id);
        if (!d) {
          missing++;
          summary.push({ listing: id, error: "listing not found or unlisted" });
          return;
        }
        if (!reserve(1, "listing-details")) return;
        const { photos, ...rest } = d;
        await push([{ ...rest, photos: photos.map((p) => p.url), photoTour: photos, checkIn: base.checkIn ?? null, checkOut: base.checkOut ?? null, currency: base.currency, scrapedAt: stamp() }], "listing-details");
        roomsDone++;
      } catch (err) {
        missing++;
        c.rotate();
        summary.push({ listing: id, error: err instanceof Error ? err.message : String(err) });
      } finally {
        give(c);
      }
    }),
  );
  if (ids.length) summary.push({ listingLinks: ids.length, delivered: roomsDone });
  free = [];

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { rows: delivered, stoppedBecause, searches: summary, listingPagesMissing: missing, requests: clients.reduce((n, c) => n + c.requests, 0), bytes: clients.reduce((n, c) => n + c.bytes, 0), ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} listings delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && summary.length && summary.every((s) => "error" in s)) throw new Error("Nothing could be read. Check the locations and links.");
  await Actor.exit(delivered > 0 ? `${delivered} listings delivered. ${REVIEW_ASK}` : "No listings found. Try a broader location, other dates or fewer filters.");
}
