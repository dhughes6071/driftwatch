/** Validates and normalizes searches. */

export interface Search {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string | null;
}

const IATA = /^[A-Z]{3}$/;

export function cleanCode(s: unknown, field: string): string {
  const v = String(s ?? "").trim().toUpperCase();
  if (!IATA.test(v)) throw new Error(`${field} must be a 3-letter airport or city code such as JFK, LHR or NYC, not "${String(s ?? "")}".`);
  return v;
}

export function cleanDate(s: unknown, field: string, today: string): string {
  const v = String(s ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new Error(`${field} must look like 2027-01-15, not "${v}".`);
  if (v < today) throw new Error(`${field} ${v} is in the past.`);
  return v;
}

export function buildSearches(
  input: { origin?: string; destination?: string; departureDate?: string; returnDate?: string; routes?: Partial<Search>[] },
  today = new Date().toISOString().slice(0, 10),
): Search[] {
  const raw: Partial<Search>[] = [...(input.routes ?? [])];
  if (input.origin || input.destination) raw.unshift({ origin: input.origin, destination: input.destination, departureDate: input.departureDate, returnDate: input.returnDate });
  const out: Search[] = [];
  raw.forEach((r, n) => {
    const where = raw.length > 1 ? ` (search ${n + 1})` : "";
    const s: Search = {
      origin: cleanCode(r.origin, `Origin${where}`),
      destination: cleanCode(r.destination, `Destination${where}`),
      departureDate: cleanDate(r.departureDate, `Departure date${where}`, today),
      returnDate: r.returnDate ? cleanDate(r.returnDate, `Return date${where}`, today) : null,
    };
    if (s.origin === s.destination) throw new Error(`Origin and destination are the same (${s.origin})${where}.`);
    if (s.returnDate && s.returnDate < s.departureDate) throw new Error(`Return date is before the departure date${where}.`);
    out.push(s);
  });
  if (!out.length) throw new Error("Add an origin, destination and departure date, or a list of routes.");
  return out;
}

/** "06:00" -> 360 minutes; empty -> null. */
export function clock(s: string | undefined, field: string): number | null {
  const v = (s ?? "").trim();
  if (!v) return null;
  const m = v.match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) throw new Error(`${field} must look like 06:00, not "${v}".`);
  return Number(m[1]) * 60 + Number(m[2] ?? 0);
}
