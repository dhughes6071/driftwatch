/**
 * Vinted parsing. Catalog (search) and item pages are Next.js pages whose
 * data sits in the React Server Components payload (self.__next_f.push
 * chunks). These pure functions decode that payload and pull out listings.
 */

export interface Site {
  host: string;
  country: string; // proxy country: each Vinted site only answers its own country well
  currency: string;
}

export const SITES: Record<string, Site> = {
  FR: { host: "www.vinted.fr", country: "FR", currency: "EUR" },
  DE: { host: "www.vinted.de", country: "DE", currency: "EUR" },
  UK: { host: "www.vinted.co.uk", country: "GB", currency: "GBP" },
  IT: { host: "www.vinted.it", country: "IT", currency: "EUR" },
  ES: { host: "www.vinted.es", country: "ES", currency: "EUR" },
  NL: { host: "www.vinted.nl", country: "NL", currency: "EUR" },
  BE: { host: "www.vinted.be", country: "BE", currency: "EUR" },
  PL: { host: "www.vinted.pl", country: "PL", currency: "PLN" },
  LT: { host: "www.vinted.lt", country: "LT", currency: "EUR" },
  CZ: { host: "www.vinted.cz", country: "CZ", currency: "CZK" },
  SK: { host: "www.vinted.sk", country: "SK", currency: "EUR" },
  AT: { host: "www.vinted.at", country: "AT", currency: "EUR" },
  LU: { host: "www.vinted.lu", country: "LU", currency: "EUR" },
  PT: { host: "www.vinted.pt", country: "PT", currency: "EUR" },
  SE: { host: "www.vinted.se", country: "SE", currency: "SEK" },
  DK: { host: "www.vinted.dk", country: "DK", currency: "DKK" },
  FI: { host: "www.vinted.fi", country: "FI", currency: "EUR" },
  RO: { host: "www.vinted.ro", country: "RO", currency: "RON" },
  HU: { host: "www.vinted.hu", country: "HU", currency: "HUF" },
  HR: { host: "www.vinted.hr", country: "HR", currency: "EUR" },
  GR: { host: "www.vinted.gr", country: "GR", currency: "EUR" },
  IE: { host: "www.vinted.ie", country: "IE", currency: "EUR" },
  US: { host: "www.vinted.com", country: "US", currency: "USD" },
};

export const siteByHost = (host: string) => {
  const h = host.toLowerCase().startsWith("www.") ? host.toLowerCase() : `www.${host.toLowerCase()}`;
  return Object.keys(SITES).find((k) => SITES[k].host === h);
};

export const SORTS: Record<string, string> = { relevance: "relevance", newest: "newest_first", priceLow: "price_low_to_high", priceHigh: "price_high_to_low" };
/** Vinted's condition ids (status_ids[]). */
export const CONDITIONS: Record<string, number> = { newWithTags: 6, newWithoutTags: 1, veryGood: 2, good: 3, satisfactory: 4 };

export interface Search {
  text?: string;
  url?: string; // a catalog link with its own filters
  sort?: string;
  minPrice?: number;
  maxPrice?: number;
  conditions?: string[];
}

export function catalogUrl(host: string, s: Search, page = 1): string {
  const u = s.url ? new URL(s.url) : new URL(`https://${host}/catalog`);
  if (!s.url && s.text) u.searchParams.set("search_text", s.text);
  if (s.sort && SORTS[s.sort]) u.searchParams.set("order", SORTS[s.sort]);
  if (s.minPrice != null) u.searchParams.set("price_from", String(s.minPrice));
  if (s.maxPrice != null) u.searchParams.set("price_to", String(s.maxPrice));
  for (const c of s.conditions ?? []) if (CONDITIONS[c]) u.searchParams.append("status_ids[]", String(CONDITIONS[c]));
  for (const k of ["time", "search_id", "search_by_image_uuid"]) u.searchParams.delete(k);
  if (page > 1) u.searchParams.set("page", String(page));
  else u.searchParams.delete("page");
  return u.toString();
}

export type Target = { type: "catalog"; url: string; site: string } | { type: "item"; id: string; url: string; site: string };

export function classifyUrl(raw: string): Target | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const site = siteByHost(u.hostname);
  if (!site) return null;
  const id = u.pathname.match(/^\/items\/(\d+)/)?.[1];
  if (id) return { type: "item", id, url: `https://${SITES[site].host}${u.pathname}`, site };
  if (/^\/(catalog|brand|vetements|women|men|kids|home)/.test(u.pathname) || u.searchParams.has("search_text")) return { type: "catalog", url: `https://${SITES[site].host}${u.pathname}${u.search}`, site };
  return null;
}

/** The page's RSC payload as one string (the JSON inside self.__next_f.push([1, "..."]) chunks). */
export function payload(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      out += JSON.parse(`"${m[1]}"`);
    } catch {
      /* skip a broken chunk */
    }
  }
  return out;
}

/** Parse the JSON object or array that starts at `start` (string-aware bracket matching). */
export function jsonAt(s: string, start: number): any {
  const open = s[start];
  const close = open === "{" ? "}" : open === "[" ? "]" : "";
  if (!close) return null;
  let depth = 0, inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      if (--depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

export interface Listing {
  id: string;
  url: string;
  title: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  price: number | null;
  currency: string | null;
  totalPrice: number | null;
  serviceFee: number | null;
  favourites: number | null;
  isPromoted: boolean;
  sellerId: string | null;
  sellerIsBusiness: boolean;
  image: string | null;
  photos: string[];
  position: number;
}

function toListing(o: any, host: string, position: number): Listing {
  const box = o.itemBox ?? {};
  const second = String(box.secondLine ?? "").split(" · ");
  return {
    id: String(o.id),
    url: `https://${host}${o.url ?? `/items/${o.id}`}`,
    title: o.title ?? null,
    brand: box.firstLine && box.firstLine !== "$undefined" ? box.firstLine : null,
    size: second.length > 1 ? second[0] || null : null,
    condition: second.length > 1 ? second.slice(1).join(" · ") || null : second[0] || null,
    price: num(o.price?.amount),
    currency: o.price?.currencyCode ?? null,
    totalPrice: num(o.totalItemPrice?.amount),
    serviceFee: num(o.serviceFee?.amount),
    favourites: num(o.favouriteCount),
    isPromoted: !!o.isPromoted,
    sellerId: o.user?.id != null ? String(o.user.id) : null,
    sellerIsBusiness: !!o.user?.isBusiness,
    image: o.photos?.[0]?.url ?? o.thumbnailUrl ?? null,
    photos: (o.photos ?? []).map((p: any) => p.url).filter(Boolean),
    position,
  };
}

export interface CatalogPage {
  items: Listing[];
  page: number;
  totalPages: number | null;
  totalItems: number | null;
}

export function parseCatalog(html: string, host: string): CatalogPage | null {
  const p = payload(html);
  if (!p) return null;
  const pg = (() => {
    const i = p.indexOf('"pagination":{"current_page"');
    return i >= 0 ? jsonAt(p, i + '"pagination":'.length) : null;
  })();
  const items: Listing[] = [];
  const seen = new Set<string>();
  for (const m of p.matchAll(/\{"id":(\d+),"title":/g)) {
    if (seen.has(m[1])) continue;
    const o = jsonAt(p, m.index!);
    if (!o?.price?.amount || !o.url) continue;
    seen.add(m[1]);
    items.push(toListing(o, host, items.length + 1));
  }
  if (!items.length && !pg) return null;
  return { items, page: pg?.current_page ?? 1, totalPages: pg?.total_pages ?? null, totalItems: pg?.total_entries ?? null };
}

export interface ItemDetails {
  id: string;
  title: string | null;
  description: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  color: string | null;
  category: string | null;
  uploaded: string | null;
  price: number | null;
  currency: string | null;
  isReserved: boolean;
  isClosed: boolean;
  canBuy: boolean;
  sellerId: string | null;
  sellerName: string | null;
  sellerRating: number | null;
  sellerReviews: number | null;
  sellerBadges: string[];
  photos: string[];
}

/** One section of an item page: {"data":{...},"name":"<name>",...}. */
function section(p: string, name: string): any {
  const i = p.indexOf(`"name":"${name}"`);
  if (i < 0) return null;
  const s = p.lastIndexOf('{"data":', i);
  const o = s >= 0 ? jsonAt(p, s) : null;
  return o?.name === name ? o.data : null;
}

export function parseItem(html: string): ItemDetails | null {
  const p = payload(html);
  const ldRaw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  let ld: any = null;
  try {
    ld = ldRaw ? JSON.parse(ldRaw) : null;
  } catch {
    /* none */
  }
  const attrs = section(p, "attributes")?.attributes ?? [];
  const attr = (code: string) => attrs.find((a: any) => a.code === code)?.data?.value ?? null;
  const seller = section(p, "seller") ?? (() => {
    const i = p.indexOf('"feedback_reputation"');
    const s = i >= 0 ? p.lastIndexOf('{"badges":', i) : -1;
    return s >= 0 ? jsonAt(p, s) : null;
  })();
  const buy = section(p, "ask_seller") ?? section(p, "buy") ?? {};
  const gallery = (() => {
    const i = p.indexOf('"is_closed"');
    const s = i >= 0 ? p.lastIndexOf("{", i) : -1;
    return s >= 0 ? jsonAt(p, s) : null;
  })();
  const id = String(buy.item_id ?? gallery?.item_id ?? ld?.offers?.url?.match(/items\/(\d+)/)?.[1] ?? "");
  if (!id && !ld) return null;
  const badges = section(p, "seller_badges_info")?.badges ?? [];
  return {
    id,
    title: ld?.name ?? null,
    description: section(p, "description")?.description ?? ld?.description ?? null,
    brand: attr("brand") ?? ld?.brand?.name ?? null,
    size: attr("size"),
    condition: attr("status"),
    color: attr("color") ?? ld?.color ?? null,
    category: ld?.category ?? null,
    uploaded: attr("upload_date"),
    price: num(ld?.offers?.price),
    currency: ld?.offers?.priceCurrency ?? null,
    isReserved: !!buy.is_reserved,
    isClosed: !!gallery?.is_closed,
    canBuy: !!buy.can_buy,
    sellerId: buy.seller_id != null ? String(buy.seller_id) : null,
    sellerName: seller?.name ?? section(p, "seller_badges_info")?.username ?? null,
    sellerRating: num(seller?.feedback_reputation) != null ? Math.round(num(seller?.feedback_reputation)! * 50) / 10 : null,
    sellerReviews: num(seller?.feedback_count),
    sellerBadges: badges.map((b: any) => b.type).filter(Boolean),
    photos: (gallery?.photos ?? []).map((ph: any) => ph.full_size_url ?? ph.url ?? ph.thumbnails?.at(-1)?.url).filter(Boolean),
  };
}

/** Cloudflare / DataDome style walls. Retried on another IP, never solved. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || (body.length < 20_000 && /cf-chl|challenge-platform|captcha|Just a moment/i.test(body));
