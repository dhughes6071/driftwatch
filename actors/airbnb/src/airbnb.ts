/**
 * Airbnb's public web pages, mapped Nov 2026 (test/fixtures). Both the search
 * page (/s/<place>/homes) and the listing page (/rooms/<id>) embed their data
 * as JSON in <script id="data-deferred-state-0">. Search: 18 listings per page,
 * at most 15 pages (270 listings) per search, next pages with ?cursor=<base64>.
 * No login, no API key.
 */

export interface SearchOptions {
  location?: string;
  url?: string;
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
  cursor?: string;
}

const ROOM_TYPES: Record<string, string> = {
  entire: "Entire home/apt",
  private: "Private room",
  shared: "Shared room",
  hotel: "Hotel room",
};

/** The search page URL for a place name or an Airbnb search link, with filters, price range and page cursor. */
export function searchUrl(o: SearchOptions): string {
  let u: URL;
  if (o.url) {
    u = new URL(o.url);
    u.hostname = "www.airbnb.com";
  } else {
    const place = (o.location ?? "").trim();
    u = new URL(`https://www.airbnb.com/s/${encodeURIComponent(place.replace(/,\s*/g, "--").replace(/\s+/g, "-"))}/homes`);
    u.searchParams.set("query", place);
  }
  const p = u.searchParams;
  const set = (k: string, v: unknown) => {
    if (v !== undefined && v !== null && v !== "" && v !== 0) p.set(k, String(v));
  };
  set("checkin", o.checkIn);
  set("checkout", o.checkOut);
  set("adults", o.adults);
  set("children", o.children);
  set("infants", o.infants);
  set("pets", o.pets);
  if (o.priceMin !== undefined) p.set("price_min", String(o.priceMin));
  if (o.priceMax !== undefined) p.set("price_max", String(o.priceMax));
  if (o.roomType && ROOM_TYPES[o.roomType]) {
    p.delete("room_types[]");
    p.append("room_types[]", ROOM_TYPES[o.roomType]);
  }
  set("min_bedrooms", o.minBedrooms);
  set("min_beds", o.minBeds);
  set("min_bathrooms", o.minBathrooms);
  if (o.currency) p.set("currency", o.currency.toUpperCase());
  p.set("locale", "en");
  if (o.cursor) p.set("cursor", o.cursor);
  else p.delete("cursor");
  return u.toString();
}

/** "1454618207724429850" from a listing link (airbnb.com/rooms/<id>, any country domain) or a bare id. */
export function listingId(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/airbnb\.[a-z.]+\/(?:[a-z-]+\/)?rooms\/(?:plus\/|luxury\/)?(\d{3,})/i) ?? s.match(/^(\d{3,})$/);
  return m ? m[1] : null;
}

export function isSearchUrl(raw: string): boolean {
  return /airbnb\.[a-z.]+\/s\//i.test(raw);
}

export function roomUrl(id: string, o: SearchOptions = {}): string {
  const u = new URL(`https://www.airbnb.com/rooms/${id}`);
  if (o.checkIn) u.searchParams.set("check_in", o.checkIn);
  if (o.checkOut) u.searchParams.set("check_out", o.checkOut);
  if (o.adults) u.searchParams.set("adults", String(o.adults));
  if (o.currency) u.searchParams.set("currency", o.currency.toUpperCase());
  u.searchParams.set("locale", "en");
  return u.toString();
}

/** The page's embedded data, or null when it isn't there. */
export function pageState(html: string): any | null {
  const m = html.match(/<script id="data-deferred-state-0"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function niobe(state: any, prefix: string): any | null {
  for (const e of state?.niobeClientData ?? []) if (typeof e?.[0] === "string" && e[0].startsWith(prefix)) return e[1]?.data ?? null;
  return null;
}

const ugc = (o: any): string | null => o?.localizedStringWithTranslationPreference ?? o?.localizedString ?? null;
const htmlText = (s: string | null | undefined) =>
  s == null
    ? null
    : s
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

/** "$1,234" -> 1234, "€162" -> 162, "1.234 kr" stays 1.234 (pages are fetched with locale=en, so commas are thousands). */
export function money(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const decodeId = (b64: string | undefined): string | null => {
  if (!b64) return null;
  try {
    return Buffer.from(b64, "base64").toString("utf8").split(":").pop() ?? null;
  } catch {
    return null;
  }
};

export interface SearchListing {
  id: string;
  url: string;
  name: string | null;
  title: string | null;
  subtitle: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  reviewsCount: number | null;
  isNew: boolean;
  price: number | null;
  originalPrice: number | null;
  priceLabel: string | null;
  priceQualifier: string | null;
  nights: number | null;
  pricePerNight: number | null;
  priceBreakdown: string[];
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  bedInfo: string[];
  badges: string[];
  isGuestFavorite: boolean;
  isSuperhost: boolean;
  photos: string[];
}

export interface SearchPage {
  listings: SearchListing[];
  cursors: string[];
  totalLabel: string | null;
}

function lineNumber(lines: string[], re: RegExp): number | null {
  for (const l of lines) {
    const m = l.match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

export function parseSearch(html: string): SearchPage | null {
  const st = pageState(html);
  const res = niobe(st, "StaysSearch")?.presentation?.staysSearch?.results;
  if (!res) return null;
  const listings: SearchListing[] = [];
  for (const r of res.searchResults ?? []) {
    const id = decodeId(r?.demandStayListing?.id);
    if (!id) continue;
    const pl = r.structuredDisplayPrice?.primaryLine ?? {};
    // Hotel rooms use an "ordered" line made of components.
    const comp = (k: string): string | null => (pl.orderedComponents ?? []).find((c: any) => c?.[k])?.[k] ?? null;
    const a11y: string = pl.accessibilityLabel ?? "";
    const priceLabel: string | null = pl.discountedPrice ?? pl.price ?? comp("discountedPrice") ?? comp("price") ?? a11y.match(/^(\S*\d[\d,.]*\S*)/)?.[1] ?? null;
    const qualifier: string | null = pl.qualifier ?? comp("qualifier") ?? a11y.match(/(for \d+ nights?|(?:per |a )?night|total)/)?.[1] ?? null;
    const nights = qualifier?.match(/(\d+)\s+nights?/)?.[1] ? Number(qualifier.match(/(\d+)\s+nights?/)![1]) : /night/.test(qualifier ?? "") ? 1 : null;
    const price = money(priceLabel);
    const breakdown: string[] = [];
    for (const g of r.structuredDisplayPrice?.explanationData?.priceDetails ?? []) for (const it of g.items ?? []) if (it.description) breakdown.push(`${it.description}: ${it.priceString}`);
    const lines: string[] = (r.structuredContent?.primaryLine ?? r.structuredContent?.mapPrimaryLine ?? []).map((x: any) => String(x.body ?? "")).filter(Boolean);
    const rl: string = r.avgRatingLocalized ?? "";
    const badges: string[] = (r.badges ?? []).map((b: any) => b.text).filter(Boolean);
    listings.push({
      id,
      url: `https://www.airbnb.com/rooms/${id}`,
      name: ugc(r.nameLocalized) ?? ugc(r.demandStayListing?.description?.name),
      title: r.title ?? null,
      subtitle: r.subtitle ?? null,
      city: r.eyebrowLocation ?? null,
      latitude: r.demandStayListing?.location?.coordinate?.latitude ?? null,
      longitude: r.demandStayListing?.location?.coordinate?.longitude ?? null,
      rating: rl.match(/^(\d(?:\.\d+)?)/) ? Number(rl.match(/^(\d(?:\.\d+)?)/)![1]) : null,
      reviewsCount: rl.match(/\((\d[\d,]*)\)/) ? Number(rl.match(/\((\d[\d,]*)\)/)![1].replace(/,/g, "")) : null,
      isNew: /^new$/i.test(rl.trim()),
      price,
      originalPrice: money(pl.originalPrice ?? comp("originalPrice")),
      priceLabel,
      priceQualifier: qualifier,
      nights,
      pricePerNight: price != null && nights ? Math.round((price / nights) * 100) / 100 : null,
      priceBreakdown: breakdown,
      bedrooms: lineNumber(lines, /^(\d+)\s+bedrooms?$/i) ?? (lines.some((l) => /^studio$/i.test(l)) ? 0 : null),
      beds: lineNumber(lines, /^(\d+)\s+beds?$/i) ?? (lines.some((l) => /^\d+\s+(queen|king|double|single|twin|sofa)/i.test(l)) ? lines.filter((l) => /^\d+\s+(queen|king|double|single|twin|sofa)/i.test(l)).reduce((n, l) => n + Number(l.match(/^\d+/)![0]), 0) : null),
      bathrooms: lineNumber(lines, /^(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?(?:half-)?baths?$/i),
      bedInfo: lines,
      badges,
      isGuestFavorite: badges.some((b) => /guest favorite/i.test(b)),
      isSuperhost: badges.some((b) => /superhost/i.test(b)),
      photos: (r.contextualPictures ?? []).map((p: any) => p.picture).filter(Boolean),
    });
  }
  const label = JSON.stringify(res.sectionConfiguration ?? {}).match(/"((?:Over )?[\d,]+\+? (?:homes|places|stays)[^"]{0,40})"/)?.[1] ?? null;
  return { listings, cursors: res.paginationInfo?.pageCursors ?? [], totalLabel: label };
}

export interface ListingDetails {
  id: string;
  url: string;
  name: string | null;
  propertyType: string | null;
  roomType: string | null;
  personCapacity: number | null;
  overview: string[];
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  description: string | null;
  highlights: string[];
  amenities: string[];
  amenitiesByGroup: Record<string, string[]>;
  unavailableAmenities: string[];
  houseRules: string[];
  safetyAndProperty: string[];
  location: { subtitle: string | null; latitude: number | null; longitude: number | null; isExact: boolean | null };
  rating: number | null;
  reviewsCount: number | null;
  categoryRatings: Record<string, number>;
  ratingDistribution: Record<string, number>;
  reviewHighlights: { topic: string; mentions: number | null; summary: string | null }[];
  isGuestFavorite: boolean;
  isNew: boolean;
  host: {
    name: string | null;
    id: string | null;
    isSuperhost: boolean;
    isVerified: boolean;
    rating: number | null;
    reviewsCount: number | null;
    yearsHosting: number | null;
    responseRate: string | null;
    responseTime: string | null;
    about: string[];
    profilePictureUrl: string | null;
  };
  photos: { url: string; caption: string | null; room: string | null }[];
}

/** Airbnb no longer sends the room type itself, but its property type says it: "Entire home", "Private room in condo", "Room in hotel". */
export function roomTypeOf(propertyType: string | null | undefined): "entire" | "private" | "shared" | "hotel" | null {
  const t = propertyType ?? "";
  if (/^entire\b/i.test(t)) return "entire";
  if (/^shared room\b/i.test(t)) return "shared";
  if (/^(hotel room|room in (a )?.*hotel)\b/i.test(t)) return "hotel";
  if (/^(private )?room\b/i.test(t)) return "private";
  return null;
}

export function parseListing(html: string, id: string): ListingDetails | null {
  const st = pageState(html);
  const data = niobe(st, "StaysPdpSections");
  const pp = data?.node?.pdpPresentation;
  if (!pp) return null;
  const meta = data?.presentation?.stayProductDetailPage?.sections?.metadata;
  const ev = meta?.loggingContext?.eventDataLogging ?? {};
  const q = pp.quality ?? {};
  const host = pp.hostInfo?.passportData ?? {};
  const groups: Record<string, string[]> = {};
  const unavailable: string[] = [];
  for (const g of pp.amenities?.seeAllAmenitiesGroups ?? []) {
    for (const a of g.amenities ?? []) {
      if (!a?.title) continue;
      if (a.available === false) unavailable.push(a.title.replace(/^Unavailable:\s*/i, ""));
      else (groups[g.title ?? "Other"] ??= []).push(a.title);
    }
  }
  const ruleLines = (sec: any): string[] => {
    const out: string[] = [];
    for (const g of sec?.groupItems ?? [])
      for (const it of g.items ?? []) {
        const d = it.description?.text ?? ugc(it.description?.content) ?? it.subtitle ?? null;
        out.push(d && !/^\d\./.test(d) ? `${it.title}: ${d}` : d ? `${it.title}: ${d}` : it.title);
      }
    return out.filter(Boolean);
  };
  const photos: ListingDetails["photos"] = [];
  const seen = new Set<string>();
  for (const stop of pp.mediaTour?.stops ?? [])
    for (const it of stop.items ?? []) {
      const url = it.image?.uri ?? it.image?.baseUrl;
      if (url && !seen.has(url)) {
        seen.add(url);
        photos.push({ url, caption: it.image?.altText ?? null, room: stop.name ?? null });
      }
    }
  for (const e of pp.heroMedia?.edges ?? []) {
    const url = e?.node?.image?.uri;
    if (url && !seen.has(url)) {
      seen.add(url);
      photos.push({ url, caption: e.node.image.altText ?? null, room: null });
    }
  }
  const cat: Record<string, number> = {};
  for (const c of q.categoryRatings ?? []) if (c.categoryType) cat[String(c.categoryType).toLowerCase()] = Number(c.localizedRating);
  const dist: Record<string, number> = {};
  for (const d of q.ratingDistribution ?? []) if (d.label) dist[d.label] = Math.round((d.percentage ?? 0) * 1000) / 10;
  const stat = (t: string) => host.stats?.find((s: any) => s.type === t)?.value;
  const rc = q.listingRatingStats?.overallRatingStats;
  const overview: string[] = pp.overview?.items ?? [];
  return {
    id,
    url: `https://www.airbnb.com/rooms/${id}`,
    name: ugc(pp.title?.content),
    propertyType: pp.sharingConfig?.propertyType ?? meta?.sharingConfig?.propertyType ?? null,
    roomType: roomTypeOf(pp.sharingConfig?.propertyType ?? meta?.sharingConfig?.propertyType) ?? ev.roomType ?? null,
    personCapacity: pp.personCapacity ?? ev.personCapacity ?? null,
    overview,
    bedrooms: lineNumber(overview, /^(\d+)\s+bedrooms?$/i) ?? (overview.some((l) => /^studio$/i.test(l)) ? 0 : null),
    beds: lineNumber(overview, /^(\d+)\s+beds?$/i),
    bathrooms: lineNumber(overview, /^(\d+(?:\.\d+)?)\s+(?:shared\s+|private\s+)?(?:half-)?baths?$/i),
    description: htmlText(ugc(pp.descriptions?.longDescriptionHtml)),
    highlights: (pp.highlights ?? []).map((h: any) => [h.headline?.localizedContent ?? h.title, h.body?.localizedContent ?? h.subtitle].filter(Boolean).join(": ")).filter(Boolean),
    amenities: Object.values(groups).flat(),
    amenitiesByGroup: groups,
    unavailableAmenities: unavailable,
    houseRules: ruleLines(pp.rules),
    safetyAndProperty: ruleLines(pp.safetyAndProperty),
    location: { subtitle: pp.location?.subtitle ?? null, latitude: pp.location?.latitude ?? ev.listingLat ?? null, longitude: pp.location?.longitude ?? ev.listingLng ?? null, isExact: pp.location?.isExactLocation ?? null },
    rating: rc?.ratingAverage ?? ev.guestSatisfactionOverall ?? null,
    reviewsCount: rc?.ratingCount != null ? Number(rc.ratingCount) : null,
    categoryRatings: cat,
    ratingDistribution: dist,
    reviewHighlights: (q.reviewTags ?? []).map((t: any) => ({ topic: t.localizedName ?? t.name, mentions: t.count ?? null, summary: t.summary?.localizedString ?? null })),
    isGuestFavorite: !!q.isGuestFavorite,
    isNew: !!q.isNewListing,
    host: {
      name: host.name ?? null,
      id: decodeId(host.userId),
      isSuperhost: !!host.isSuperhost,
      isVerified: !!host.isVerified,
      rating: host.ratingAverage ?? null,
      reviewsCount: host.ratingCount ?? null,
      yearsHosting: host.timeAsHost?.years ?? (stat("YEARS_HOSTING") ? Number(stat("YEARS_HOSTING")) : null),
      responseRate: pp.hostInfo?.responseRateText?.replace(/^Response rate:\s*/i, "") ?? null,
      responseTime: pp.hostInfo?.responseTimeText ?? null,
      about: (pp.hostInfo?.highlights ?? []).map((h: any) => h.text?.text).filter(Boolean),
      profilePictureUrl: host.profilePictureUrl ?? null,
    },
    photos,
  };
}
