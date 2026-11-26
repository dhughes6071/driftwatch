/**
 * Parses a Google Flights results page.
 *
 * The page embeds its data in AF_initDataCallback({key: 'ds:1', ... data: [...]}).
 * In ds:1 (mapped against live pages, Nov 2026):
 *   [2][0]  "best" itineraries      [3][0]  other itineraries
 *   [5]     price insights: [code, [_, lowest], [_, median], [_, diff], [_, typical low], [_, typical high], …, [10] = [[[ms, price], …]] history]
 * Each itinerary item: [0] = itinerary, [1] = [[_, price], bookingToken].
 * Itinerary: [0] airline code, [1] airline names, [2] legs, [3] from, [4] date, [5] time,
 *   [6] to, [7] date, [8] time, [9] minutes, [13] layovers, [22] emissions.
 * Leg: [3] from, [4] from name, [5] to name, [6] to, [8] dep time, [10] arr time,
 *   [11] minutes, [14] legroom, [17] aircraft, [20] dep date, [21] arr date,
 *   [22] [carrier, number, _, carrier name], [31] CO2 grams.
 */

export function extractData(html: string, key = "ds:1"): any | null {
  const re = /AF_initDataCallback\(\{key: '([^']+)',[\s\S]*?data:([\s\S]*?), sideChannel: \{\}\}\);/g;
  for (const m of html.matchAll(re)) {
    if (m[1] === key) {
      try {
        return JSON.parse(m[2]);
      } catch {
        return null;
      }
    }
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** [2027, 1, 15] + [11, 10] -> "2027-01-15T11:10" (airport local time). Google omits minute 0. */
export function localTime(date: any, time: any): string | null {
  if (!Array.isArray(date) || date.length < 3) return null;
  const [y, mo, d] = date;
  const h = Array.isArray(time) ? (time[0] ?? 0) : 0;
  const mi = Array.isArray(time) ? (time[1] ?? 0) : 0;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
}

export const humanDuration = (min: number | null) =>
  min == null ? null : `${Math.floor(min / 60)} hr${min % 60 ? ` ${min % 60} min` : ""}`;


export interface Insights {
  priceLevel: string | null;
  lowestPrice: number | null;
  typicalPriceLow: number | null;
  typicalPriceHigh: number | null;
  priceHistory: { date: string; price: number }[];
}

export function parseInsights(ds: any): Insights | null {
  const p = ds?.[5];
  if (!Array.isArray(p)) return null;
  const num = (x: any) => (Array.isArray(x) && typeof x[1] === "number" ? x[1] : null);
  const lowest = num(p[1]);
  const lo = num(p[4]);
  const hi = num(p[5]);
  // Google's verdict compares today's lowest price with the typical range ("$179 is typical",
  // range $70–215, checked against the live page). Its numeric level code isn't stable, so derive it.
  const priceLevel = lowest == null || lo == null || hi == null ? null : lowest < lo ? "low" : lowest > hi ? "high" : "typical";
  return {
    priceLevel,
    lowestPrice: lowest,
    typicalPriceLow: lo,
    typicalPriceHigh: hi,
    priceHistory: (p[10]?.[0] ?? [])
      .filter((x: any) => Array.isArray(x) && typeof x[1] === "number")
      .map((x: any) => ({ date: new Date(x[0]).toISOString().slice(0, 10), price: x[1] })),
  };
}

export interface Flight {
  isBest: boolean;
  price: number | null;
  airline: string;
  airlineCodes: string[];
  flightNumbers: string[];
  stops: number;
  layovers: { airport: string; airportName: string | null; city: string | null; durationMinutes: number | null }[];
  departAirport: string;
  departAt: string | null;
  arriveAirport: string;
  arriveAt: string | null;
  totalDurationMinutes: number | null;
  duration: string | null;
  co2Kg: number | null;
  co2TypicalKg: number | null;
  co2DiffPercent: number | null;
  legs: {
    flightNumber: string;
    airline: string | null;
    airlineCode: string | null;
    from: string;
    fromName: string | null;
    to: string;
    toName: string | null;
    departAt: string | null;
    arriveAt: string | null;
    durationMinutes: number | null;
    aircraft: string | null;
    legroom: string | null;
  }[];
}

export function parseItinerary(item: any, isBest: boolean): Flight | null {
  const i = item?.[0];
  if (!Array.isArray(i) || !Array.isArray(i[2])) return null;
  const legs = (i[2] as any[]).map((l) => ({
    flightNumber: l?.[22] ? `${l[22][0] ?? ""}${l[22][1] ?? ""}` : "",
    airline: l?.[22]?.[3] ?? null,
    airlineCode: l?.[22]?.[0] ?? null,
    from: String(l?.[3] ?? ""),
    fromName: l?.[4] ?? null,
    to: String(l?.[6] ?? ""),
    toName: l?.[5] ?? null,
    departAt: localTime(l?.[20], l?.[8]),
    arriveAt: localTime(l?.[21], l?.[10]),
    durationMinutes: typeof l?.[11] === "number" ? l[11] : null,
    aircraft: l?.[17] ?? null,
    legroom: l?.[14] ?? null,
  }));
  const em = i[22];
  const g = (x: any) => (typeof x === "number" ? Math.round(x / 1000) : null);
  const price = item?.[1]?.[0]?.[1];
  const minutes = typeof i[9] === "number" ? i[9] : null;
  return {
    isBest,
    price: typeof price === "number" ? price : null,
    airline: (i[1] ?? []).join(", "),
    airlineCodes: [...new Set(legs.map((l) => l.airlineCode).filter((c): c is string => !!c))],
    flightNumbers: legs.map((l) => l.flightNumber).filter(Boolean),
    stops: Math.max(0, legs.length - 1),
    layovers: (i[13] ?? []).map((x: any) => ({ airport: String(x?.[1] ?? ""), airportName: x?.[4] ?? null, city: x?.[5] ?? null, durationMinutes: typeof x?.[0] === "number" ? x[0] : null })),
    departAirport: String(i[3] ?? legs[0]?.from ?? ""),
    departAt: localTime(i[4], i[5]),
    arriveAirport: String(i[6] ?? legs.at(-1)?.to ?? ""),
    arriveAt: localTime(i[7], i[8]),
    totalDurationMinutes: minutes,
    duration: humanDuration(minutes),
    co2Kg: Array.isArray(em) ? g(em[7]) : null,
    co2TypicalKg: Array.isArray(em) ? g(em[8]) : null,
    co2DiffPercent: Array.isArray(em) && typeof em[3] === "number" ? em[3] : null,
    legs,
  };
}

export function parseFlights(ds: any): Flight[] {
  const best = (ds?.[2]?.[0] ?? []).map((x: any) => parseItinerary(x, true));
  const other = (ds?.[3]?.[0] ?? []).map((x: any) => parseItinerary(x, false));
  return [...best, ...other].filter((f): f is Flight => !!f);
}
