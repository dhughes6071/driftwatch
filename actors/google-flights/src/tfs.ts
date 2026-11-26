/**
 * Google Flights encodes a search in the `tfs` URL parameter: a protobuf
 * message, base64url-encoded. Field numbers (mapped from the site's own links):
 *
 *   Info        { repeated FlightData data = 3; repeated Passenger passengers = 8; Seat seat = 9; Trip trip = 19; }
 *   FlightData  { string date = 2; int32 max_stops = 5; repeated string airlines = 6; Airport from = 13; Airport to = 14; }
 *   Airport     { int32 kind = 1; string code = 2; }   (kind 1 = airport, 2 = city)
 *   Seat        1 economy, 2 premium economy, 3 business, 4 first
 *   Trip        1 round trip, 2 one way, 3 multi-city
 *   Passenger   1 adult, 2 child, 3 infant in seat, 4 infant on lap
 */
const varint = (n: number): number[] => {
  const out: number[] = [];
  let v = n >>> 0;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
};
const key = (field: number, wire: number) => varint((field << 3) | wire);
const vField = (field: number, n: number) => [...key(field, 0), ...varint(n)];
const bField = (field: number, bytes: number[]) => [...key(field, 2), ...varint(bytes.length), ...bytes];
const sField = (field: number, s: string) => bField(field, [...Buffer.from(s, "utf8")]);

export const SEATS = { economy: 1, premium_economy: 2, business: 3, first: 4 } as const;
export const TRIPS = { round_trip: 1, one_way: 2, multi_city: 3 } as const;

export interface Leg {
  date: string;
  from: string;
  to: string;
  maxStops?: number | null;
  airlines?: string[];
}

export interface Passengers {
  adults: number;
  children?: number;
  infantsInSeat?: number;
  infantsOnLap?: number;
}

const airport = (code: string) => [...vField(1, code.length === 3 && /^[A-Z]{3}$/.test(code) ? 1 : 2), ...sField(2, code)];

export function encodeTfs(legs: Leg[], pax: Passengers, seat: keyof typeof SEATS, trip: keyof typeof TRIPS): string {
  const bytes: number[] = [];
  for (const l of legs) {
    const fd = [
      ...sField(2, l.date),
      ...(l.maxStops != null ? vField(5, l.maxStops) : []),
      ...(l.airlines ?? []).flatMap((a) => sField(6, a)),
      ...bField(13, airport(l.from)),
      ...bField(14, airport(l.to)),
    ];
    bytes.push(...bField(3, fd));
  }
  const list = [
    ...Array(pax.adults).fill(1),
    ...Array(pax.children ?? 0).fill(2),
    ...Array(pax.infantsInSeat ?? 0).fill(3),
    ...Array(pax.infantsOnLap ?? 0).fill(4),
  ];
  for (const p of list) bytes.push(...vField(8, p));
  bytes.push(...vField(9, SEATS[seat]), ...vField(19, TRIPS[trip]));
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const flightsUrl = (tfs: string, opts: { currency: string; language: string; market: string }) =>
  `https://www.google.com/travel/flights?tfs=${tfs}&hl=${encodeURIComponent(opts.language)}&gl=${encodeURIComponent(opts.market)}&curr=${encodeURIComponent(opts.currency)}`;
