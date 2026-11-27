/**
 * Pure helpers for both stores: reading app links, building requests and
 * parsing answers. Mapped against live answers, Nov 2026 (test/fixtures).
 *
 * Google Play: reviews come from the Play Store web app's own batchexecute
 * call (rpc "UsvDTd"), up to 150 per page with a paging token; app details
 * from the details page's `ds:5` data block.
 *
 * App Store: reviews come from Apple's public customer-reviews RSS feed
 * (50 per page, at most 10 pages = 500 per country and sort order); app
 * details from the iTunes lookup API.
 */

export type Store = "googlePlay" | "appStore";
export interface AppRef {
  store: Store;
  id: string;
  input: string;
}

/** Reads a Play Store or App Store link, a package name (com.spotify.music) or an Apple id (324684580 / id324684580). */
export function parseApp(raw: string, prefer?: Store): AppRef | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^(id)?\d{6,12}$/i.test(input)) return { store: "appStore", id: input.replace(/^id/i, ""), input };
  // A package name (com.spotify.music), but not a bare domain like spotify.com.
  if (/^[a-zA-Z][\w]*(\.[a-zA-Z0-9_]+)+$/.test(input)) {
    const parts = input.split(".");
    const domainLike = parts.length === 2 && /^(com|net|org|io|app|co|ai|dev)$/i.test(parts[1]);
    if (!domainLike) return { store: "googlePlay", id: input, input };
  }
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (u.hostname.endsWith("play.google.com")) {
    const id = u.searchParams.get("id");
    return id ? { store: "googlePlay", id, input } : null;
  }
  if (u.hostname.endsWith("apps.apple.com") || u.hostname.endsWith("itunes.apple.com")) {
    const id = u.pathname.match(/\/id(\d+)/)?.[1] ?? u.searchParams.get("id");
    return id && /^\d+$/.test(id) ? { store: "appStore", id, input } : null;
  }
  // A package name that looks like a domain (com.example.app is fine; example.com is not an app).
  if (prefer === "googlePlay" && /^[\w.]+$/.test(input)) return { store: "googlePlay", id: input, input };
  return null;
}

export interface Review {
  store: Store;
  appId: string;
  reviewId: string;
  userName: string | null;
  userImage: string | null;
  rating: number | null;
  title: string | null;
  text: string | null;
  date: string | null;
  appVersion: string | null;
  thumbsUp: number | null;
  replyText: string | null;
  replyDate: string | null;
  reviewUrl: string | null;
}

// ---------- Google Play ----------

export const GP_SORT = { relevant: 1, newest: 2, rating: 3 } as const;

/** Form body for one page of Play Store reviews. `stars` 1-5 filters by rating. */
export function gpReviewsBody(appId: string, sort: keyof typeof GP_SORT, count: number, token: string | null, stars?: number | null): string {
  // The star filter sits in the second slot ([null, stars]); [stars] alone is ignored by Google.
  const filter = stars ? [null, stars] : [];
  const inner = JSON.stringify([null, null, [2, GP_SORT[sort], [count, null, token], null, filter], [appId, 7]]);
  return "f.req=" + encodeURIComponent(JSON.stringify([[["UsvDTd", inner, null, "generic"]]]));
}

export function gpReviewsUrl(lang: string, country: string): string {
  return `https://play.google.com/_/PlayStoreUi/data/batchexecute?rpcids=UsvDTd&hl=${encodeURIComponent(lang)}&gl=${encodeURIComponent(country.toLowerCase())}`;
}

const isoFromSec = (s: unknown) => (typeof s === "number" && s > 0 ? new Date(s * 1000).toISOString() : null);

/**
 * Reviews and the next-page token from a batchexecute answer. Returns null
 * when the answer holds no review payload at all (an error or an unknown app),
 * and an empty list at the end of the reviews.
 */
export function gpParseReviews(body: string, appId: string, lang: string): { reviews: Review[]; next: string | null } | null {
  const start = body.indexOf("[[");
  if (start < 0) return null;
  let outer: any;
  try {
    // The answer is several JSON chunks separated by length lines; the first chunk holds the payload.
    const firstLine = body.slice(start).split("\n")[0];
    outer = JSON.parse(firstLine);
  } catch {
    return null;
  }
  const entry = (outer as any[]).find((e) => Array.isArray(e) && e[0] === "wrb.fr" && e[1] === "UsvDTd");
  if (!entry) return null;
  if (entry[2] == null) return { reviews: [], next: null };
  let inner: any;
  try {
    inner = JSON.parse(entry[2]);
  } catch {
    return null;
  }
  const list: any[] = Array.isArray(inner?.[0]) ? inner[0] : [];
  const reviews = list.filter((r) => Array.isArray(r) && typeof r[0] === "string").map((r): Review => ({
    store: "googlePlay",
    appId,
    reviewId: r[0],
    userName: r[1]?.[0] ?? null,
    userImage: r[1]?.[1]?.[3]?.[2] ?? null,
    rating: typeof r[2] === "number" ? r[2] : null,
    title: null,
    text: r[4] ?? null,
    date: isoFromSec(r[5]?.[0]),
    appVersion: r[10] ?? null,
    thumbsUp: typeof r[6] === "number" ? r[6] : 0,
    replyText: r[7]?.[1] ?? null,
    replyDate: isoFromSec(r[7]?.[2]?.[0]),
    reviewUrl: `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}&hl=${encodeURIComponent(lang)}&reviewId=${encodeURIComponent(r[0])}`,
  }));
  const tail = inner?.[inner.length - 1];
  const next = Array.isArray(tail) && typeof tail[1] === "string" && tail[1] ? tail[1] : null;
  return { reviews, next };
}

export function gpDetailsUrl(appId: string, lang: string, country: string): string {
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}&hl=${encodeURIComponent(lang)}&gl=${encodeURIComponent(country.toLowerCase())}`;
}

export interface AppDetails {
  store: Store;
  appId: string;
  title: string | null;
  developer: string | null;
  developerUrl: string | null;
  rating: number | null;
  ratingCount: number | null;
  reviewCount: number | null;
  histogram: Record<string, number> | null;
  installs: string | null;
  minInstalls: number | null;
  price: number | null;
  currency: string | null;
  genre: string | null;
  contentRating: string | null;
  version: string | null;
  updated: string | null;
  released: string | null;
  icon: string | null;
  summary: string | null;
  description: string | null;
  url: string;
}

function at(x: any, path: number[]): any {
  for (const p of path) {
    if (!Array.isArray(x)) return undefined;
    x = x[p];
  }
  return x;
}

/** App details from a Play Store details page; null when the page has no app data (unknown or removed app). */
export function gpParseDetails(html: string, appId: string, url: string): AppDetails | null {
  const m = html.match(/AF_initDataCallback\(\{key: 'ds:5'[\s\S]*?data:([\s\S]*?), sideChannel: \{\}\}\);<\/script>/);
  if (!m) return null;
  let d: any;
  try {
    d = JSON.parse(m[1])?.[1]?.[2];
  } catch {
    return null;
  }
  if (!Array.isArray(d)) return null;
  const hist = at(d, [51, 1]);
  const devPath = at(d, [68, 1, 4, 2]);
  const micros = at(d, [57, 0, 0, 0, 0, 1, 0, 0]);
  return {
    store: "googlePlay",
    appId,
    title: at(d, [0, 0]) ?? null,
    developer: at(d, [68, 0]) ?? null,
    developerUrl: typeof devPath === "string" ? `https://play.google.com${devPath}` : null,
    rating: num(at(d, [51, 0, 1])),
    ratingCount: num(at(d, [51, 2, 1])),
    reviewCount: num(at(d, [51, 3, 1])),
    histogram: Array.isArray(hist) ? Object.fromEntries([1, 2, 3, 4, 5].map((s) => [String(s), Number(hist[s]?.[1] ?? 0)])) : null,
    installs: at(d, [13, 0]) ?? null,
    minInstalls: num(at(d, [13, 1])),
    price: typeof micros === "number" ? micros / 1e6 : null,
    currency: at(d, [57, 0, 0, 0, 0, 1, 0, 1]) ?? null,
    genre: at(d, [79, 0, 0, 0]) ?? null,
    contentRating: at(d, [9, 0]) ?? null,
    version: at(d, [140, 0, 0, 0]) ?? null,
    updated: isoFromSec(at(d, [145, 0, 1, 0])),
    released: at(d, [10, 0]) ?? null,
    icon: at(d, [95, 0, 3, 2]) ?? null,
    summary: at(d, [73, 0, 1]) ?? null,
    description: at(d, [72, 0, 1]) ?? null,
    url,
  };
}

const num = (v: unknown) => (typeof v === "number" ? v : v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// ---------- App Store ----------

export const APPLE_SORT = { newest: "mostrecent", helpful: "mosthelpful" } as const;

export function appleRssUrl(appId: string, country: string, page: number, sort: keyof typeof APPLE_SORT): string {
  return `https://itunes.apple.com/${country.toLowerCase()}/rss/customerreviews/page=${page}/id=${appId}/sortby=${APPLE_SORT[sort]}/json`;
}

/** Reviews from one RSS page, and whether a next page exists. Apple stops at page 10. */
export function appleParseRss(body: string, appId: string, country: string): { reviews: Review[]; hasNext: boolean } | null {
  let j: any;
  try {
    j = JSON.parse(body);
  } catch {
    return null;
  }
  const feed = j?.feed;
  if (!feed) return null;
  const entries: any[] = Array.isArray(feed.entry) ? feed.entry : feed.entry ? [feed.entry] : [];
  // Older feeds put the app itself first (it has im:name and no rating).
  const reviews = entries.filter((e) => e?.["im:rating"]).map((e): Review => ({
    store: "appStore",
    appId,
    reviewId: String(e.id?.label ?? ""),
    userName: e.author?.name?.label ?? null,
    userImage: null,
    rating: num(e["im:rating"]?.label),
    title: e.title?.label ?? null,
    text: e.content?.label ?? null,
    date: e.updated?.label ? new Date(e.updated.label).toISOString() : null,
    appVersion: e["im:version"]?.label ?? null,
    thumbsUp: num(e["im:voteSum"]?.label),
    replyText: null,
    replyDate: null,
    reviewUrl: `https://apps.apple.com/${country.toLowerCase()}/app/id${appId}?see-all=reviews`,
  }));
  const links: any[] = Array.isArray(feed.link) ? feed.link : [];
  const self = links.find((l) => l?.attributes?.rel === "self")?.attributes?.href ?? "";
  const last = links.find((l) => l?.attributes?.rel === "last")?.attributes?.href ?? "";
  const pageOf = (s: string) => Number(s.match(/page=(\d+)/)?.[1] ?? 0);
  return { reviews, hasNext: reviews.length > 0 && pageOf(self) < pageOf(last) };
}

export function appleLookupUrl(appId: string, country: string): string {
  return `https://itunes.apple.com/lookup?id=${appId}&country=${country.toLowerCase()}&entity=software`;
}

export function appleParseLookup(body: string, appId: string): AppDetails | null {
  let r: any;
  try {
    r = JSON.parse(body)?.results?.find((x: any) => String(x.trackId) === appId);
  } catch {
    return null;
  }
  if (!r) return null;
  return {
    store: "appStore",
    appId,
    title: r.trackName ?? null,
    developer: r.artistName ?? r.sellerName ?? null,
    developerUrl: r.artistViewUrl ?? null,
    rating: num(r.averageUserRating),
    ratingCount: num(r.userRatingCount),
    reviewCount: null,
    histogram: null,
    installs: null,
    minInstalls: null,
    price: num(r.price),
    currency: r.currency ?? null,
    genre: r.primaryGenreName ?? null,
    contentRating: r.contentAdvisoryRating ?? r.trackContentRating ?? null,
    version: r.version ?? null,
    updated: r.currentVersionReleaseDate ?? null,
    released: r.releaseDate ?? null,
    icon: r.artworkUrl512 ?? r.artworkUrl100 ?? null,
    summary: null,
    description: r.description ?? null,
    url: (r.trackViewUrl ?? `https://apps.apple.com/app/id${appId}`).replace(/\?.*$/, ""),
  };
}
