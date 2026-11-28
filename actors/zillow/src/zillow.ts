/**
 * Zillow parsing: the search API answer (async-create-search-page-state),
 * search pages (for a place's map area and region), and property pages.
 * Pure functions, tested on saved answers.
 */

export interface Bounds {
  west: number;
  east: number;
  south: number;
  north: number;
}

export interface QueryState {
  mapBounds: Bounds;
  regionSelection?: { regionId: number; regionType: number }[];
  filterState?: Record<string, unknown>;
  usersSearchTerm?: string;
}

export const ZILLOW = "https://www.zillow.com";
export const API = `${ZILLOW}/async-create-search-page-state`;

export type ListingType = "forSale" | "forRent" | "sold";

/** Zillow's own filter codes (from its search page). */
const NOT_FOR_SALE = { fsba: { value: false }, fsbo: { value: false }, nc: { value: false }, cmsn: { value: false }, auc: { value: false }, fore: { value: false } };
const HOME_TYPE_KEYS: Record<string, string> = { house: "sf", townhouse: "tow", multiFamily: "mf", condo: "con", land: "land", apartment: "apa", manufactured: "manu", apartmentOrCondo: "apco" };
export const SORTS: Record<string, string> = { relevance: "globalrelevanceex", newest: "days", priceLow: "pricea", priceHigh: "priced", bedrooms: "beds", bathrooms: "baths", size: "size", lotSize: "lot" };

export interface Filters {
  listingType?: ListingType;
  minPrice?: number;
  maxPrice?: number;
  minBeds?: number;
  minBaths?: number;
  homeTypes?: string[];
  daysOnZillow?: string; // "1", "7", "14", "30", "90", "6m", "12m", "24m", "36m" (sold: sold within)
  sort?: string;
}

/** Zillow's filterState for these filters. Rent prices use the monthly payment filter. */
export function filterState(f: Filters): Record<string, unknown> {
  const s: Record<string, unknown> = { sortSelection: { value: SORTS[f.sort ?? "relevance"] ?? SORTS.relevance } };
  if (f.listingType === "forRent") Object.assign(s, { fr: { value: true } }, NOT_FOR_SALE);
  if (f.listingType === "sold") Object.assign(s, { rs: { value: true } }, NOT_FOR_SALE);
  if (f.minPrice != null || f.maxPrice != null) s[f.listingType === "forRent" ? "mp" : "price"] = { ...(f.minPrice != null ? { min: f.minPrice } : {}), ...(f.maxPrice != null ? { max: f.maxPrice } : {}) };
  if (f.minBeds) s.beds = { min: f.minBeds };
  if (f.minBaths) s.baths = { min: f.minBaths };
  if (f.homeTypes?.length) {
    for (const [name, key] of Object.entries(HOME_TYPE_KEYS)) if (!f.homeTypes.includes(name)) s[key] = { value: false };
  }
  if (f.daysOnZillow) s.doz = { value: f.daysOnZillow };
  return s;
}

/** The search request body for an area, a region and a filter state. */
export function apiBody(q: QueryState, fs: Record<string, unknown>, requestId = 2): string {
  return JSON.stringify({
    searchQueryState: { pagination: {}, isMapVisible: true, isListVisible: true, mapBounds: q.mapBounds, ...(q.regionSelection?.length ? { regionSelection: q.regionSelection } : {}), ...(q.usersSearchTerm ? { usersSearchTerm: q.usersSearchTerm } : {}), filterState: fs },
    wants: { cat1: ["mapResults"] },
    requestId,
    isDebugRequest: false,
  });
}

/** Four quarters of an area, for searches with more homes than one answer holds (500). */
export function quarters(b: Bounds): Bounds[] {
  const mx = (b.west + b.east) / 2, my = (b.south + b.north) / 2;
  return [
    { west: b.west, east: mx, south: my, north: b.north },
    { west: mx, east: b.east, south: my, north: b.north },
    { west: b.west, east: mx, south: b.south, north: my },
    { west: mx, east: b.east, south: b.south, north: my },
  ];
}

/** "Austin, TX" -> https://www.zillow.com/homes/Austin-TX_rb/ (Zillow resolves the place on that page). */
export const placeUrl = (place: string) => `${ZILLOW}/homes/${encodeURIComponent(place.trim().replace(/,?\s+/g, "-").replace(/,/g, ""))}_rb/`;

const nextData = (html: string): any => {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
};

/** A search page's map area, region and filters, plus Zillow's count. */
export function parseSearchPage(html: string): { query: QueryState; total: number | null; title: string | null } | null {
  const s = nextData(html)?.props?.pageProps?.searchPageState;
  const q = s?.queryState;
  if (!q?.mapBounds) return null;
  return {
    query: { mapBounds: q.mapBounds, regionSelection: q.regionSelection, filterState: q.filterState, usersSearchTerm: q.usersSearchTerm },
    total: s?.cat1?.searchList?.totalResultCount ?? null,
    title: s?.searchPageSeoObject?.baseUrl ?? null,
  };
}

/** The searchQueryState carried in a Zillow search link (when the user moved the map or set filters). */
export function queryFromLink(raw: string): QueryState | null {
  try {
    const u = new URL(raw);
    const p = u.searchParams.get("searchQueryState");
    if (!p) return null;
    const q = JSON.parse(p);
    return q?.mapBounds ? { mapBounds: q.mapBounds, regionSelection: q.regionSelection, filterState: q.filterState, usersSearchTerm: q.usersSearchTerm } : null;
  } catch {
    return null;
  }
}

/** Filter state from a link uses {value: x} wrappers already; keep it, but drop map/paging leftovers. */
export function cleanLinkFilters(fs: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(fs ?? {}) };
  if (!out.sortSelection) out.sortSelection = { value: SORTS.relevance };
  return out;
}

export function classifyUrl(raw: string): { type: "home"; zpid: string; url: string } | { type: "search"; url: string } | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  if (!/(^|\.)zillow\.com$/i.test(u.hostname)) return null;
  const zpid = u.pathname.match(/\/(\d+)_zpid/)?.[1];
  if (zpid) return { type: "home", zpid, url: `${ZILLOW}${u.pathname}` };
  if (/^\/(homedetails|apartments|b)\//.test(u.pathname)) return { type: "home", zpid: "", url: `${ZILLOW}${u.pathname}` };
  return { type: "search", url: `${ZILLOW}${u.pathname}${u.search}` };
}

const iso = (ms: unknown) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /\d/.test(v) ? Number(v.replace(/[^\d.]/g, "")) || null : null);
const abs = (u: unknown) => (typeof u === "string" && u ? (u.startsWith("http") ? u : `${ZILLOW}${u}`) : null);

export interface Home {
  zpid: string | null;
  url: string | null;
  address: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zipcode: string | null;
  latitude: number | null;
  longitude: number | null;
  status: string | null;
  statusText: string | null;
  homeType: string | null;
  price: number | null;
  priceText: string | null;
  beds: number | null;
  baths: number | null;
  livingArea: number | null;
  lotArea: number | null;
  lotAreaUnit: string | null;
  zestimate: number | null;
  rentZestimate: number | null;
  taxAssessedValue: number | null;
  priceChange: number | null;
  priceReduction: string | null;
  datePriceChanged: string | null;
  dateSold: string | null;
  daysOnZillow: number | null;
  brokerName: string | null;
  openHouse: string | null;
  flexText: string | null;
  isBuilding: boolean;
  buildingName: string | null;
  unitCount: number | null;
  minBeds: number | null;
  minBaths: number | null;
  minArea: number | null;
  phone: string | null;
  image: string | null;
  has3DModel: boolean;
  hasVideo: boolean;
  isFeatured: boolean;
}

export function toHome(m: any): Home {
  const h = m?.hdpData?.homeInfo ?? {};
  const isBuilding = !!m?.isBuilding;
  const phone = (m?.listCardRecommendation?.ctaRecommendations ?? []).find((c: any) => c?.contentType === "PHONE")?.displayString ?? null;
  const zpid = String(h.zpid ?? m?.zpid ?? "") || null;
  return {
    zpid: isBuilding ? null : zpid,
    url: abs(m?.detailUrl),
    address: m?.address ?? ([h.streetAddress, h.city, [h.state, h.zipcode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null),
    street: h.streetAddress ?? m?.addressStreet ?? null,
    city: h.city ?? m?.addressCity ?? null,
    state: h.state ?? m?.addressState ?? null,
    zipcode: h.zipcode ?? m?.addressZipcode ?? null,
    latitude: h.latitude ?? m?.latLong?.latitude ?? null,
    longitude: h.longitude ?? m?.latLong?.longitude ?? null,
    status: h.homeStatus ?? m?.statusType ?? null,
    statusText: isBuilding ? (m?.statusType === "FOR_RENT" ? "For rent" : null) : m?.statusText ?? null,
    homeType: h.homeType || (isBuilding ? "APARTMENT_BUILDING" : null),
    price: num(h.price) ?? num(m?.unformattedPrice) ?? (isBuilding ? num(m?.price) : null),
    priceText: m?.price ?? null,
    beds: num(h.bedrooms ?? m?.beds),
    baths: num(h.bathrooms ?? m?.baths) != null ? Math.round(num(h.bathrooms ?? m?.baths)! * 10) / 10 : null,
    livingArea: num(h.livingArea ?? m?.area),
    lotArea: num(h.lotAreaValue),
    lotAreaUnit: h.lotAreaUnit ?? null,
    zestimate: num(h.zestimate),
    rentZestimate: num(h.rentZestimate),
    taxAssessedValue: num(h.taxAssessedValue),
    priceChange: num(h.priceChange),
    priceReduction: h.priceReduction ?? null,
    datePriceChanged: iso(h.datePriceChanged),
    dateSold: iso(h.dateSold),
    daysOnZillow: typeof h.daysOnZillow === "number" && h.daysOnZillow >= 0 ? h.daysOnZillow : typeof h.timeOnZillow === "number" ? Math.floor(h.timeOnZillow / 86_400_000) : typeof m?.timeOnZillow === "number" ? Math.floor(m.timeOnZillow / 86_400_000) : null,
    brokerName: m?.brokerName ?? null,
    openHouse: h.openHouse ?? null,
    flexText: m?.flexFieldText ?? m?.listCardRecommendation?.flexFieldRecommendations?.[0]?.displayString ?? null,
    isBuilding,
    buildingName: m?.buildingName ?? null,
    unitCount: num(m?.unitCount),
    minBeds: num(m?.minBeds),
    minBaths: num(m?.minBaths),
    minArea: num(m?.minArea),
    phone,
    image: m?.imgSrc ?? null,
    has3DModel: !!m?.has3DModel,
    hasVideo: !!m?.hasVideo,
    isFeatured: !!(h.isFeatured || m?.isFeaturedListing),
  };
}

export interface ApiPage {
  total: number | null;
  homes: Home[];
}

export function parseApi(body: string): ApiPage | null {
  let j: any;
  try {
    j = JSON.parse(body);
  } catch {
    return null;
  }
  const sr = j?.cat1?.searchResults;
  if (!sr) return null;
  const list = [...(sr.mapResults ?? []), ...(sr.listResults ?? [])];
  const seen = new Set<string>();
  const homes: Home[] = [];
  for (const m of list) {
    const h = toHome(m);
    const key = h.zpid ?? h.url ?? `${h.latitude},${h.longitude}`;
    if (seen.has(key)) continue;
    seen.add(key);
    homes.push(h);
  }
  return { total: j?.cat1?.searchList?.totalResultCount ?? null, homes };
}

export interface Details {
  description: string | null;
  yearBuilt: number | null;
  monthlyHoaFee: number | null;
  lotSize: number | null;
  pricePerSquareFoot: number | null;
  zestimate: number | null;
  rentZestimate: number | null;
  lastSoldPrice: number | null;
  mlsId: string | null;
  mlsName: string | null;
  listingAgent: string | null;
  listingPhone: string | null;
  brokerageName: string | null;
  neighborhood: string | null;
  county: string | null;
  openHouses: { start: string; end: string }[];
  priceHistory: { date: string; event: string | null; price: number | null }[];
  taxHistory: { year: number | null; tax: number | null; value: number | null }[];
  schools: { name: string; rating: number | null; level: string | null; distance: number | null }[];
  facts: Record<string, unknown>;
  photos: string[];
  highlights: string[];
}

/** The property object in a home page (inside the page's gdpClientCache). */
export function propertyOf(html: string): any {
  const nd = nextData(html);
  const raw = nd?.props?.pageProps?.componentProps?.gdpClientCache;
  if (raw) {
    try {
      const cache = typeof raw === "string" ? JSON.parse(raw) : raw;
      for (const v of Object.values(cache) as any[]) if (v?.property?.zpid) return v.property;
    } catch {
      /* fall through */
    }
  }
  return null;
}

export function parseDetails(html: string): (Details & { home: Partial<Home> }) | null {
  const p = propertyOf(html);
  if (!p) return null;
  const rf = p.resoFacts ?? {};
  const facts: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rf)) {
    if (v == null || v === "" || v === false || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v))) continue;
    if (["atAGlanceFacts", "bedrooms", "bathrooms", "homeType", "yearBuilt", "lotSize", "pricePerSquareFoot"].includes(k)) continue;
    facts[k] = v;
  }
  const photos = (p.responsivePhotos ?? p.photos ?? [])
    .map((ph: any) => {
      const jpegs = ph?.mixedSources?.jpeg ?? [];
      return jpegs.length ? jpegs[jpegs.length - 1].url : ph?.url ?? null;
    })
    .filter(Boolean);
  const a = p.attributionInfo ?? {};
  return {
    home: {
      zpid: String(p.zpid),
      url: abs(p.hdpUrl),
      street: p.streetAddress ?? p.address?.streetAddress ?? null,
      city: p.city ?? null,
      state: p.state ?? null,
      zipcode: p.zipcode ?? null,
      address: [p.streetAddress, p.city, [p.state, p.zipcode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
      latitude: p.latitude ?? null,
      longitude: p.longitude ?? null,
      status: p.homeStatus ?? null,
      homeType: p.homeType ?? null,
      price: num(p.price),
      beds: num(p.bedrooms),
      baths: num(p.bathrooms),
      livingArea: num(p.livingArea ?? p.livingAreaValue),
      lotArea: num(p.lotAreaValue),
      lotAreaUnit: p.lotAreaUnits ?? null,
      brokerName: p.brokerageName ?? null,
    },
    description: p.description ?? null,
    yearBuilt: num(p.yearBuilt ?? rf.yearBuilt),
    monthlyHoaFee: num(p.monthlyHoaFee),
    lotSize: num(p.lotSize ?? rf.lotSize),
    pricePerSquareFoot: num(rf.pricePerSquareFoot),
    zestimate: num(p.zestimate),
    rentZestimate: num(p.rentZestimate),
    lastSoldPrice: num(p.lastSoldPrice),
    mlsId: a.mlsId ?? p.mlsid ?? null,
    mlsName: a.mlsName ?? null,
    listingAgent: a.agentName ?? a.listingAgentAttributionContact ?? null,
    listingPhone: a.agentPhoneNumber ?? a.listingAttributionContact ?? null,
    brokerageName: a.brokerName ?? p.brokerageName ?? null,
    neighborhood: p.neighborhoodRegion?.name ?? null,
    county: p.county ?? null,
    openHouses: (p.openHouseSchedule ?? []).map((o: any) => ({ start: o.startTime, end: o.endTime })),
    priceHistory: (p.priceHistory ?? []).map((h: any) => ({ date: h.date, event: h.event ?? null, price: num(h.price) })),
    taxHistory: (p.taxHistory ?? []).map((t: any) => ({ year: t.time ? new Date(t.time).getUTCFullYear() : null, tax: num(t.taxPaid), value: num(t.value) })),
    schools: (p.schools ?? []).map((s: any) => ({ name: s.name, rating: num(s.rating), level: s.level ?? null, distance: num(s.distance) })),
    facts,
    photos,
    highlights: [...new Set<string>((p.homeInsights ?? []).flatMap((g: any) => (g.insights ?? []).flatMap((i: any) => i.phrases ?? [])))],
  };
}

/** Bot walls (PerimeterX "press and hold", 403 pages). Retried on another IP, never solved. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || /px-captcha|Press &amp; Hold|Press & Hold|perimeterx/i.test(body.slice(0, 5000));
