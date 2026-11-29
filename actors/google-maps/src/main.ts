/**
 * Apify Actor entry point -- "Google Maps Scraper".
 *
 * One row per place: name, categories, address, coordinates, rating, review
 * count, phone, website, opening hours, attributes, price level, closed
 * status and Maps link, from searches ("dentists" + "Austin, TX") or Maps
 * search links. No browser: it uses the Maps web app's own search call.
 *
 * One map view gives about 140 places. Above that, the area is covered with a
 * grid of smaller views, nearest first, until the cap is reached.
 *
 * MONETIZATION: pay-per-event, `place` per row delivered.
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { geocodeAnswer, gridCenters, parseMapsUrl, parseSearch, searchUrl, type Place } from "./maps.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["placeId", "cid"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/google-maps-scraper";
const EVENT = "place";
const WORKERS = 6;
const PAGE = 20;
const ONE_VIEW_MAX = 140;

interface Input {
  searchTerms?: string[];
  locations?: string[];
  startUrls?: (string | { url?: string })[];
  maxPlacesPerSearch?: number;
  searchRadiusKm?: number;
  language?: string;
  country?: string;
  minRating?: number;
  minReviews?: number;
  skipClosed?: boolean;
  categoryFilter?: string[];
  websiteFilter?: "any" | "with" | "without";
  onlyWithPhone?: boolean;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

interface Search {
  label: string;
  query: string;
  lat: number;
  lng: number;
  zoom: number;
}

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

function km(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

async function run(input: Input) {
  const terms = (input.searchTerms ?? []).map((t) => t.trim()).filter(Boolean);
  const locations = (input.locations ?? []).map((t) => t.trim()).filter(Boolean);
  const urls = (input.startUrls ?? []).map((u) => (typeof u === "string" ? u : u?.url ?? "").trim()).filter(Boolean);
  if (!terms.length && !urls.length) throw new Error("Add at least one search term (with a location) or a Google Maps search link.");
  const perSearch = Math.max(1, Math.floor(input.maxPlacesPerSearch ?? 100));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 5000));
  const hl = (input.language ?? "en").trim() || "en";
  const gl = (input.country ?? "us").trim().toLowerCase() || "us";
  const cats = (input.categoryFilter ?? []).map((c) => c.trim().toLowerCase()).filter(Boolean);

  // Residential by default: shared datacenter IPs often get pages for other users' map areas (10x slower in tests).
  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] });
  const clients: Client[] = [];
  const client = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const fetchSearch = (c: Client, u: string) =>
    c.fetch(u, {}, (s, b) => {
      if (s !== 200) return { retry: `HTTP ${s}` };
      return b.includes(")]}'") ? { ok: b } : { retry: "not a Maps answer" };
    });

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

  // 1. Turn locations into coordinates, and build the searches.
  const geo = client();
  const searches: Search[] = [];
  const summary: Record<string, unknown>[] = [];
  const located = new Map<string, { name: string; lat: number; lng: number } | null>();
  for (const loc of locations) {
    try {
      const g = geocodeAnswer((await fetchSearch(geo, searchUrl(loc, 0, 0, 3, 0, hl, gl))) ?? "");
      located.set(loc, g);
      if (g) log.info(`Location "${loc}": ${g.name} (${g.lat.toFixed(4)}, ${g.lng.toFixed(4)}).`);
      else log.warning(`Couldn't find the location "${loc}"; its searches are skipped.`);
    } catch (err) {
      log.warning(`Location "${loc}" failed: ${err instanceof Error ? err.message : err}`);
      located.set(loc, null);
    }
  }
  for (const t of terms) {
    if (!locations.length) {
      // No location: Google reads it from the term ("dentists in Austin TX"), so resolve the term itself.
      const g = geocodeAnswer((await fetchSearch(geo, searchUrl(t, 0, 0, 3, 0, hl, gl))) ?? "");
      if (g) searches.push({ label: t, query: t, lat: g.lat, lng: g.lng, zoom: 13 });
      else {
        log.warning(`"${t}" has no location; add one under Locations (for example "Austin, TX").`);
        summary.push({ search: t, error: "no location" });
      }
      continue;
    }
    for (const loc of locations) {
      const g = located.get(loc);
      if (g) searches.push({ label: `${t} — ${loc}`, query: t, lat: g.lat, lng: g.lng, zoom: 13 });
    }
  }
  for (const u of urls) {
    const m = parseMapsUrl(u);
    if (!m) {
      log.warning(`Not a Google Maps search link, skipped: ${u}`);
      continue;
    }
    if (m.lat != null && m.lng != null) searches.push({ label: u, query: m.query, lat: m.lat, lng: m.lng, zoom: Math.min(17, Math.max(10, m.zoom ?? 13)) });
    else {
      const g = geocodeAnswer((await fetchSearch(geo, searchUrl(m.query, 0, 0, 3, 0, hl, gl))) ?? "");
      if (g) searches.push({ label: u, query: m.query, lat: g.lat, lng: g.lng, zoom: 13 });
    }
  }
  if (!searches.length) throw new Error("No search could be placed on the map. Check the locations.");

  // 2. Run each search: one view, or a grid of views when more than one view holds.
  const seen = new Set<string>();
  let filtered = 0;
  let outside = 0;
  const keep = (p: Place) => {
    if (input.skipClosed !== false && (p.permanentlyClosed || p.temporarilyClosed)) return false;
    if (input.minRating != null && (p.rating ?? 0) < input.minRating) return false;
    if (input.minReviews != null && (p.reviewsCount ?? 0) < input.minReviews) return false;
    if (cats.length && !p.categories.some((c) => cats.some((w) => c.toLowerCase().includes(w)))) return false;
    if (input.websiteFilter === "with" && !p.website) return false;
    if (input.websiteFilter === "without" && p.website) return false;
    if (input.onlyWithPhone && !p.phone) return false;
    return true;
  };

  async function one(c: Client, s: Search) {
    let got = 0;
    let views = 0;
    // Strict filters (e.g. "without a website") can reject most places; stop after reading 8 per place wanted
    // (at least 300), so a filter that matches almost nothing can't run for hours.
    let scanned = 0;
    let capped = false;
    const scanCap = Math.max(300, perSearch * 8);
    const radius = input.searchRadiusKm && input.searchRadiusKm > 0 ? input.searchRadiusKm : perSearch > ONE_VIEW_MAX ? Math.min(50, 5 + perSearch / 60) : 0;
    // A zoom-14 view is about 7 km across at mid latitudes; cells overlap a little so nothing falls between them.
    const centers = radius > 0 ? gridCenters(s.lat, s.lng, radius, 4) : [{ lat: s.lat, lng: s.lng }];
    const zoom = radius > 0 ? 14 : s.zoom;
    // Shared proxy IPs sometimes get a page for another user's map area; anything far outside ours is dropped (and free).
    const limitKm = radius > 0 ? radius + 10 : Math.max(15, 2 * 15 * 2 ** (13 - zoom));
    const inArea = (p: Place) => p.lat == null || p.lng == null || km(s.lat, s.lng, p.lat, p.lng) <= limitKm;
    const viewQueue = [...centers];
    const viewWorker = async (vc: Client) => {
    for (let ctr = viewQueue.shift(); ctr; ctr = viewQueue.shift()) {
      if (got >= perSearch || done() || capped) break;
      views++;
      if (centers.length > 1) await Actor.setStatusMessage(`${s.label}: ${got} places so far, map view ${views} of ${centers.length}`);
      let emptyViews = 0;
      for (let off = 0; off < 200 && got < perSearch && !done() && !capped; off += PAGE) {
        const places = parseSearch((await fetchSearch(vc, searchUrl(s.query, ctr.lat, ctr.lng, zoom, off, hl, gl))) ?? "") ?? [];
        if (!places.length) break;
        scanned += places.length;
        if (scanned > scanCap) {
          capped = true;
          break;
        }
        const local = places.filter(inArea);
        outside += places.length - local.length;
        if (!local.length) break;
        const fresh = local.filter((p) => !seen.has(p.placeId));
        for (const p of fresh) seen.add(p.placeId);
        const kept = fresh.filter((p) => {
          const k = keep(p);
          if (!k) filtered++;
          return k;
        });
        // Reserve before awaiting: this search's map views run in parallel (a cap of 400 once let 453 through).
        const take = Math.max(0, Math.min(kept.length, perSearch - got));
        const firstRank = got + 1;
        got += take;
        const rows = kept.slice(0, take).map((p, i) => ({ ...p, searchTerm: s.query, searchLabel: s.label, rank: firstRank + i, scrapedAt: new Date().toISOString() }));
        const pushed = await push(rows);
        got -= take - pushed;
        if (!fresh.length) emptyViews++;
        if (places.length < PAGE || emptyViews >= 2) break;
      }
    }
    };
    // A grid's map views run 4 at a time, each on its own IP.
    await Promise.all([viewWorker(c), ...Array.from({ length: Math.min(3, centers.length - 1) }, () => viewWorker(client()))]);
    summary.push({ search: s.label, mapViews: views, placesRead: scanned, places: got, ...(capped ? { note: "stopped early: your filters matched few places" } : {}) });
    log.info(`${s.label}: ${got} places${views > 1 ? ` from ${views} map views` : ""}${capped ? ` (stopped after reading ${scanned} places: your filters matched few of them)` : ""}.`);
  }

  const queue = [...searches];
  let failed = 0;
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = client();
      for (let s = queue.shift(); s; s = queue.shift()) {
        if (done()) break;
        try {
          await one(c, s);
        } catch (err) {
          failed++;
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Search "${s.label}" stopped: ${msg}`);
          summary.push({ search: s.label, error: msg });
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    places: delivered,
    filteredOut: filtered,
    outsideSearchArea: outside,
    stoppedBecause,
    searches: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} places delivered, ${filtered} left out by your filters (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (searches.length && failed === searches.length) throw new Error("Google Maps didn't answer. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} places delivered.`
      : delivered > 0 ? `${delivered} places delivered. ${REVIEW_ASK}`
      : "No places matched. Loosen the filters or try another location.",
  );
}
