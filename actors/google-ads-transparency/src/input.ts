/** Turns what people paste into search targets. */

export type Target =
  | { kind: "advertiser"; advertiserId: string; query: string }
  | { kind: "creative"; advertiserId: string; creativeId: string; query: string }
  | { kind: "domain"; domain: string; query: string }
  | { kind: "name"; name: string; query: string };

/** One query string -> one target. Accepts advertiser ids, Transparency Center links, websites and brand names. */
export function classify(raw: string): Target | null {
  const query = String(raw ?? "").trim();
  if (!query) return null;
  const adv = query.match(/\b(AR\d{10,})\b/);
  const cr = query.match(/\b(CR\d{10,})\b/);
  if (/adstransparency\.google\./i.test(query)) {
    if (adv && cr) return { kind: "creative", advertiserId: adv[1], creativeId: cr[1], query };
    if (adv) return { kind: "advertiser", advertiserId: adv[1], query };
    const d = query.match(/[?&]domain=([^&#]+)/i);
    if (d) return { kind: "domain", domain: cleanDomain(decodeURIComponent(d[1])), query };
    return null;
  }
  if (/^AR\d{10,}$/.test(query)) return { kind: "advertiser", advertiserId: query, query };
  // A website: has a dot, no spaces (with or without https:// and a path).
  if (!/\s/.test(query) && /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(query)) {
    return { kind: "domain", domain: cleanDomain(query), query };
  }
  return { kind: "name", name: query, query };
}

export function cleanDomain(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

/** "2026-01-31" -> 20260131; empty -> null. Refuses other formats so a typo isn't silently ignored. */
export function ymdNumber(s: string | undefined, field: string): number | null {
  const v = (s ?? "").trim();
  if (!v) return null;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`${field} must look like 2026-01-31 (year-month-day), not "${v}".`);
  return Number(m[1] + m[2] + m[3]);
}

/** Google keeps about a year of history; the date filter needs both ends. */
export function dateWindow(from: string | undefined, to: string | undefined, today = new Date()): { from: number | null; to: number | null } {
  let f = ymdNumber(from, "Shown from");
  let t = ymdNumber(to, "Shown until");
  if (!f && !t) return { from: null, to: null };
  const todayN = Number(today.toISOString().slice(0, 10).replace(/-/g, ""));
  if (!t) t = todayN;
  if (!f) {
    const yearAgo = new Date(today.getTime() - 365 * 86_400_000);
    f = Number(yearAgo.toISOString().slice(0, 10).replace(/-/g, ""));
  }
  if (f > t) throw new Error("Shown from is after Shown until.");
  return { from: f, to: t };
}
