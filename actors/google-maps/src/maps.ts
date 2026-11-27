/**
 * Google Maps search, through the same data call the Maps web app makes
 * (www.google.com/search?tbm=map&pb=...). No browser. Mapped against live
 * answers, Nov 2026 (test/fixtures).
 *
 * The `pb` parameter below is the one the Maps page itself preloads; only the
 * query, viewport (center, span) and page offset change. Each page holds up to
 * 20 places in answer[64][i][1].
 */

// The Maps page's own preload parameters, with {Q}, {D}, {LNG}, {LAT}, {OFF} filled in per request.
const PB_TAIL =
  "!3m2!1i1024!2i768!4f13.1!7i20{OFF}!10b1!12m58!1m5!18b1!30b1!31m1!1b1!34e1!2m4!5m1!6e2!20e3!39b1!6m29!32i1!49b1!63m0!66b1!85b1!114b1!149b1!206b1!209b1!212b1!215b1!216b1!222b1!223b1!234b1!235b1!246b1!253b1!260b1!262b1!266b1!270b1!271b1!273b1!281b1!294b1!302i300!303i100!327m0!10b1!12b1!13b1!14b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!46m1!1b0!96b1!97m1!2b1!99b1!19m4!2m3!1i360!2i120!4i8!20m57!2m2!1i203!2i100!3m2!2i4!5b1!6m6!1m2!1i86!2i86!1m2!1i408!2i240!7m33!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e4!1m3!1e9!2b1!3e2!2b1!9b0!15m8!1m7!1m2!1m1!1e2!2m2!1i195!2i195!3i20!22m5!1sNZwJa52DIv2mptQP3ZSCwQs!7e81!14m1!3sNZwJa52DIv2mptQP3ZSCwQs!15i9937!24m108!1m25!13m9!2b1!3b1!4b1!6i1!8b1!9b1!14b1!20b1!25b1!18m14!3b1!4b1!5b1!6b1!13b1!14b1!17b1!21b1!22b1!32b1!33m1!1b1!34b1!36e2!10m1!8e3!11m1!3e1!17b1!20m2!1e3!1e6!24b1!25b1!26b1!27b1!29b1!30m1!2b1!36b1!37b1!39m3!2m2!2i1!3i1!43b1!52b1!54m1!1b1!55b1!56m1!1b1!61m2!1m1!1e1!65m5!3m4!1m3!1m2!1i224!2i298!72m22!1m8!2b1!5b1!7b1!12m4!1b1!2b1!4m1!1e1!4b1!8m10!1m6!4m1!1e1!4m1!1e3!4m1!1e4!3sother_user_google_review_posts__and__hotel_and_vr_partner_review_posts!6m1!1e1!9b1!89b1!90m2!1m1!1e2!98m4!1b1!2b1!3b1!6b0!103b1!113b1!114m3!1b1!2m1!1b1!117b1!122m1!1b1!126b1!127b1!128m1!1b1!26m4!2m3!1i80!2i92!4i8!30m28!1m6!1m2!1i0!2i0!2m2!1i530!2i768!1m6!1m2!1i974!2i0!2m2!1i1024!2i768!1m6!1m2!1i0!2i0!2m2!1i1024!2i20!1m6!1m2!1i0!2i748!2m2!1i1024!2i768!34m19!2b1!3b1!4b1!6b1!8m6!1b1!3b1!4b1!5b1!6b1!7b1!9b1!12b1!14b1!20b1!23b1!25b1!26b1!31b1!37m1!1e81!42b1!49m10!3b1!6m2!1b1!2b1!7m2!1e3!2b1!8b1!9b1!10e2!50m3!2e2!3m1!3b1!61b1!67m5!7b1!10b1!14b1!15m1!1b0!69i805!77b1";

/**
 * The viewport size Maps puts in !1d for a zoom level at a latitude. Calibrated
 * on the Maps page's own request: 55135.09 at zoom 13.1 over Austin (30.2672).
 */
const SPAN_K = (55135.0909427703 * 2 ** 13.1) / Math.cos((30.2672 * Math.PI) / 180);
export function spanForZoom(lat: number, zoom: number): number {
  return (SPAN_K * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

export function searchUrl(q: string, lat: number, lng: number, zoom: number, offset: number, hl: string, gl: string): string {
  const pb =
    `!1s${q.replace(/!/g, " ")}!4m8!1m3!1d${spanForZoom(lat, zoom)}!2d${lng}!3d${lat}` +
    PB_TAIL.replace("{OFF}", offset > 0 ? `!8i${offset}` : "");
  return `https://www.google.com/search?tbm=map&authuser=0&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl.toLowerCase())}&q=${encodeURIComponent(q)}&pb=${encodeURIComponent(pb)}`;
}

/** The JSON inside a tbm=map answer (it starts with )]}' and may be wrapped in {"c":..,"d":..}). */
export function answerJson(body: string): any[] | null {
  let s = body.split('/*""*/')[0].trim();
  try {
    if (s.startsWith("{")) s = JSON.parse(s).d;
    const i = s.indexOf("\n");
    return JSON.parse(i >= 0 && s.startsWith(")]}'") ? s.slice(i + 1) : s);
  } catch {
    return null;
  }
}

const at = (x: any, ...path: number[]): any => {
  for (const p of path) {
    if (!Array.isArray(x)) return undefined;
    x = x[p];
  }
  return x;
};

export interface Place {
  placeId: string;
  name: string;
  categories: string[];
  category: string | null;
  address: string | null;
  street: string | null;
  city: string | null;
  neighborhood: string | null;
  countryCode: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  reviewsCount: number | null;
  priceLevel: string | null;
  phone: string | null;
  phoneInternational: string | null;
  website: string | null;
  description: string | null;
  openingHours: { day: string; hours: string }[];
  attributes: Record<string, string[]>;
  permanentlyClosed: boolean;
  temporarilyClosed: boolean;
  timezone: string | null;
  imageUrl: string | null;
  featureId: string | null;
  cid: string | null;
  googleMapsUrl: string;
}

function cityFromLine(line: string | undefined): string | null {
  if (!line) return null;
  // UK and Canadian postcodes contain letters: "Leeds LS1 4BR", "Toronto, ON M5V 2T6".
  line = line.replace(/\s+[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/, "").replace(/\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d$/, "");
  const m = line.match(/^([^,\d]+?)(?:,|\s+\d|$)/) ?? line.match(/^\d[\d\s-]*\s+([^,]+)/);
  return m ? m[1].trim() : null;
}

export function parsePlace(p: any[]): Place | null {
  const placeId = at(p, 78);
  const name = at(p, 11);
  if (typeof placeId !== "string" || typeof name !== "string") return null;
  const cats: string[] = Array.isArray(at(p, 13)) ? at(p, 13).filter((c: unknown) => typeof c === "string") : [];
  const rc = at(p, 4, 8);
  const phoneRaw = at(p, 178, 0);
  const hours: { day: string; hours: string }[] = (at(p, 203, 0) ?? [])
    .filter((d: any) => Array.isArray(d) && typeof d[0] === "string")
    .map((d: any) => ({ day: d[0], hours: (d[3] ?? []).map((h: any) => h?.[0]).filter(Boolean).join(", ") || "Closed" }));
  const attributes: Record<string, string[]> = {};
  for (const group of at(p, 100, 1) ?? []) {
    const title = group?.[1];
    const vals = (group?.[2] ?? []).filter((v: any) => at(v, 2, 0) === 1).map((v: any) => v?.[1]).filter(Boolean);
    if (typeof title === "string" && vals.length) attributes[title] = vals;
  }
  const blob = JSON.stringify(at(p, 88) ?? "") + JSON.stringify(at(p, 203) ?? "");
  const cid = at(p, 181, 5) ?? at(p, 227, 0, 5) ?? null;
  const desc = at(p, 32, 1, 1) ?? at(p, 32, 0, 1) ?? null;
  const addrLines: string[] = Array.isArray(at(p, 2)) ? at(p, 2) : [];
  return {
    placeId,
    name,
    categories: cats,
    category: cats[0] ?? null,
    address: at(p, 39) ?? (addrLines.join(", ") || null),
    street: addrLines[0] ?? at(p, 82, 1) ?? null,
    // The city is in the address parts, or else the second-to-last address line ("Austin, TX 78704" -> Austin).
    city: at(p, 82, 3) ?? cityFromLine(addrLines[addrLines.length - 1]) ?? null,
    neighborhood: at(p, 14) ?? null,
    countryCode: at(p, 243) ?? null,
    lat: typeof at(p, 9, 2) === "number" ? at(p, 9, 2) : null,
    lng: typeof at(p, 9, 3) === "number" ? at(p, 9, 3) : null,
    rating: typeof at(p, 4, 7) === "number" ? at(p, 4, 7) : null,
    reviewsCount: typeof rc === "number" ? rc : null,
    priceLevel: typeof at(p, 4, 2) === "string" ? at(p, 4, 2) : null,
    phone: phoneRaw?.[0] ?? null,
    // [1] lists the number's formats: 1 = local, 2 = international (+1 512-852-2300).
    phoneInternational: (phoneRaw?.[1] ?? []).find((f: any) => f?.[1] === 2)?.[0] ?? null,
    website: at(p, 7, 0) ?? null,
    description: typeof desc === "string" ? desc : null,
    openingHours: hours,
    attributes,
    permanentlyClosed: /permanently closed/i.test(blob),
    temporarilyClosed: /temporarily closed/i.test(blob),
    timezone: at(p, 30) ?? null,
    imageUrl: at(p, 37, 0, 0, 6, 0) ?? null,
    featureId: at(p, 10) ?? null,
    cid: typeof cid === "string" ? cid : null,
    googleMapsUrl: `https://www.google.com/maps/place/?q=place_id:${placeId}`,
  };
}

/** Places on one page of results (empty at the end). */
export function parseSearch(body: string): Place[] | null {
  const a = answerJson(body);
  if (!a) return null;
  const list = Array.isArray(a[64]) ? a[64] : [];
  return list.map((r: any) => (Array.isArray(r?.[1]) ? parsePlace(r[1]) : null)).filter((x: Place | null): x is Place => x != null);
}

/** The viewport Google answered for (center and span), useful to geocode a typed location. */
export function answerViewport(body: string): { lat: number; lng: number; span: number } | null {
  const a = answerJson(body);
  const v = at(a, 1, 0);
  return Array.isArray(v) && typeof v[2] === "number" ? { span: v[0], lng: v[1], lat: v[2] } : null;
}

/** A Google Maps search link (maps/search/<query>/@lat,lng,zoomz) -> its query and viewport. */
export function parseMapsUrl(link: string): { query: string; lat?: number; lng?: number; zoom?: number } | null {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  if (!/(^|\.)google\.[a-z.]+$/.test(u.hostname) || !u.pathname.startsWith("/maps")) return null;
  const q = u.pathname.match(/\/maps\/search\/([^/@]+)/)?.[1] ?? u.searchParams.get("q");
  if (!q) return null;
  const at = u.pathname.match(/@(-?[\d.]+),(-?[\d.]+),([\d.]+)z/);
  return { query: decodeURIComponent(q.replace(/\+/g, " ")), ...(at ? { lat: Number(at[1]), lng: Number(at[2]), zoom: Math.round(Number(at[3])) } : {}) };
}

/** Grid of map centers covering a circle, nearest to the middle first. */
export function gridCenters(lat: number, lng: number, radiusKm: number, cellKm: number): { lat: number; lng: number }[] {
  const n = Math.max(0, Math.ceil(radiusKm / cellKm));
  const dLat = cellKm / 111.32;
  const dLng = cellKm / (111.32 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const out: { lat: number; lng: number; d: number }[] = [];
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const d = Math.hypot(i, j) * cellKm;
      if (d <= radiusKm + cellKm / 2) out.push({ lat: lat + i * dLat, lng: lng + j * dLng, d });
    }
  return out.sort((a, b) => a.d - b.d).map(({ lat, lng }) => ({ lat, lng }));
}

/** The place a location search lands on (a city, a ZIP code): its name and center. */
export function geocodeAnswer(body: string): { name: string; lat: number; lng: number } | null {
  const a = answerJson(body);
  const one = a?.[0]?.[1]?.[0]?.[14] ?? (Array.isArray(a?.[64]) ? a![64][0]?.[1] : undefined);
  const lat = one?.[9]?.[2], lng = one?.[9]?.[3];
  return typeof lat === "number" && typeof lng === "number" ? { name: one?.[11] ?? "", lat, lng } : null;
}
