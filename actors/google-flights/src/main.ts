/**
 * Apify Actor entry point -- "Google Flights Scraper".
 *
 * One row per flight option on Google Flights for each route and date:
 * price, airlines, flight numbers, stops and layovers, times, duration,
 * aircraft, legroom and CO2, plus Google's price insights (low / typical /
 * high and the typical range).
 *
 * MONETIZATION: pay-per-event, `flight` per row delivered.
 */
import { Actor, log } from "apify";
import { FlightsClient } from "./client.ts";
import { buildSearches, clock, type Search } from "./input.ts";
import { extractData, parseFlights, parseInsights, type Flight } from "./parse.ts";
import { SEATS, encodeTfs, flightsUrl } from "./tfs.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard("json");

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/google-flights-scraper";

interface Input {
  origin?: string;
  destination?: string;
  departureDate?: string;
  returnDate?: string;
  routes?: Partial<Search>[];
  adults?: number;
  children?: number;
  infantsInSeat?: number;
  infantsOnLap?: number;
  cabinClass?: keyof typeof SEATS;
  maxStops?: string;
  airlines?: string[];
  excludeAirlines?: string[];
  maxPrice?: number;
  maxDurationMinutes?: number;
  departureTimeFrom?: string;
  departureTimeTo?: string;
  sortBy?: "best" | "price" | "duration" | "departure";
  maxResultsPerSearch?: number;
  maxResults?: number;
  currency?: string;
  market?: string;
  language?: string;
  includePriceInsights?: boolean;
  includePriceHistory?: boolean;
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
  const searches = buildSearches(input);
  const pax = {
    adults: clamp(input.adults ?? 1, 1, 9),
    children: clamp(input.children ?? 0, 0, 8),
    infantsInSeat: clamp(input.infantsInSeat ?? 0, 0, 8),
    infantsOnLap: clamp(input.infantsOnLap ?? 0, 0, 8),
  };
  if (pax.adults + pax.children + pax.infantsInSeat + pax.infantsOnLap > 9) throw new Error("Google Flights allows at most 9 passengers per search.");
  if (pax.infantsOnLap > pax.adults) throw new Error("Each lap infant needs an adult.");
  const cabin = input.cabinClass && input.cabinClass in SEATS ? input.cabinClass : "economy";
  const maxStops = input.maxStops && input.maxStops !== "any" ? Number(input.maxStops) : null;
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  const market = (input.market ?? "US").trim().toUpperCase();
  const language = (input.language ?? "en").trim();
  const keep = new Set((input.airlines ?? []).map((a) => a.trim().toUpperCase()).filter(Boolean));
  const drop = new Set((input.excludeAirlines ?? []).map((a) => a.trim().toUpperCase()).filter(Boolean));
  const depFrom = clock(input.departureTimeFrom, "Earliest departure time");
  const depTo = clock(input.departureTimeTo, "Latest departure time");
  const perSearch = clamp(input.maxResultsPerSearch ?? 50, 1, 300);
  const maxResults = Math.max(1, input.maxResults ?? 1000);
  const includeInsights = input.includePriceInsights ?? true;
  const sortBy = input.sortBy ?? "best";

  const proxy = await Actor.createProxyConfiguration(
    (input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" },
  );

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Pushes up to the caps; counts from the budget check (the owner's own runs report chargedCount 0). */
  async function push(items: Record<string, unknown>[]): Promise<number> {
    let n = Math.min(items.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit("flight");
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: parallel searches call this at the same moment (a cap of 3 once let 6 through).
    delivered += n;
    const res = await Actor.pushData(items.slice(0, n), "flight");
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  const keepFlight = (f: Flight) => {
    if (maxStops != null && f.stops > maxStops) return false;
    if (keep.size && !f.airlineCodes.some((c) => keep.has(c))) return false;
    if (drop.size && f.airlineCodes.some((c) => drop.has(c))) return false;
    if (input.maxPrice != null && (f.price == null || f.price > input.maxPrice)) return false;
    if (input.maxDurationMinutes != null && f.totalDurationMinutes != null && f.totalDurationMinutes > input.maxDurationMinutes) return false;
    const t = f.departAt ? Number(f.departAt.slice(11, 13)) * 60 + Number(f.departAt.slice(14, 16)) : null;
    if (t != null && depFrom != null && t < depFrom) return false;
    if (t != null && depTo != null && t > depTo) return false;
    return true;
  };
  const sorter: Record<string, (a: Flight, b: Flight) => number> = {
    best: () => 0,
    price: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
    duration: (a, b) => (a.totalDurationMinutes ?? Infinity) - (b.totalDurationMinutes ?? Infinity),
    departure: (a, b) => String(a.departAt).localeCompare(String(b.departAt)),
  };

  const summary: Record<string, unknown>[] = [];
  const results: (Record<string, unknown>[] | null)[] = new Array(searches.length).fill(null);
  let nextToPush = 0;
  const flush = async () => {
    while (nextToPush < results.length && results[nextToPush] !== null) {
      const rows = results[nextToPush]!;
      nextToPush++;
      if (rows.length) await push(rows);
      if (done()) break;
    }
  };

  async function one(client: FlightsClient, s: Search): Promise<Record<string, unknown>[]> {
    const trip = s.returnDate ? "round_trip" : "one_way";
    const legs = [{ date: s.departureDate, from: s.origin, to: s.destination, maxStops }];
    if (s.returnDate) legs.push({ date: s.returnDate, from: s.destination, to: s.origin, maxStops });
    const url = flightsUrl(encodeTfs(legs, pax, cabin, trip), { currency, language, market });
    const html = await client.page(url, (h) => Array.isArray(extractData(h)));
    const ds = extractData(html);
    const insights = includeInsights ? parseInsights(ds) : null;
    const seen = new Set<string>();
    let flights = parseFlights(ds).filter((f) => {
      const k = `${f.flightNumbers.join("+")}@${f.departAt}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const found = flights.length;
    flights = flights.filter(keepFlight).sort(sorter[sortBy] ?? sorter.best).slice(0, perSearch);
    summary.push({ route: `${s.origin}-${s.destination}`, departureDate: s.departureDate, returnDate: s.returnDate, found, kept: flights.length });
    log.info(`${s.origin} → ${s.destination} ${s.departureDate}${s.returnDate ? ` / ${s.returnDate}` : ""}: ${found} flights found, ${flights.length} kept.`);
    return flights.map((f, i) => ({
      type: "flight",
      rank: i + 1,
      origin: s.origin,
      destination: s.destination,
      departureDate: s.departureDate,
      returnDate: s.returnDate,
      tripType: trip,
      cabinClass: cabin,
      passengers: pax,
      currency,
      ...f,
      ...(insights
        ? {
            priceLevel: insights.priceLevel,
            typicalPriceLow: insights.typicalPriceLow,
            typicalPriceHigh: insights.typicalPriceHigh,
            ...(input.includePriceHistory && i === 0 ? { priceHistory: insights.priceHistory } : {}),
          }
        : {}),
      googleFlightsUrl: url,
      scrapedAt: new Date().toISOString(),
    }));
  }

  const queue = searches.map((s, i) => ({ s, i }));
  const clients = Array.from({ length: Math.min(WORKERS, queue.length) }, () =>
    new FlightsClient({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) }),
  );
  await Promise.all(
    clients.map(async (client) => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (done()) {
          results[job.i] = [];
          continue;
        }
        try {
          results[job.i] = await one(client, job.s);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${job.s.origin} → ${job.s.destination} ${job.s.departureDate}: ${msg}`);
          summary.push({ route: `${job.s.origin}-${job.s.destination}`, departureDate: job.s.departureDate, error: msg });
          results[job.i] = [];
        }
        await flush();
      }
    }),
  );
  await flush();

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    delivered,
    stoppedBecause,
    searches: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} flights delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("Google Flights didn't answer for any of the searches. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} flights delivered.`
      : delivered > 0 ? `${delivered} flights delivered. ${REVIEW_ASK}`
      : "No flights matched. Check the dates and codes, or loosen the filters.",
  );
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, Math.floor(Number(n) || 0)));
}
