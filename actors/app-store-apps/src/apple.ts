/**
 * Apple's public App Store feeds (mapped Nov 2026, test/fixtures):
 *  - iTunes Search API: itunes.apple.com/search?entity=software (up to 200);
 *  - iTunes Lookup API: itunes.apple.com/lookup?id=a,b,c (apps, or a developer's apps);
 *  - top charts RSS: itunes.apple.com/{cc}/rss/{chart}/limit=N[/genre=N]/json (Apple stops at 100).
 */

export const CHARTS = {
  "top-free": "topfreeapplications",
  "top-paid": "toppaidapplications",
  "top-grossing": "topgrossingapplications",
  "top-free-ipad": "topfreeipadapplications",
  "top-paid-ipad": "toppaidipadapplications",
  "top-grossing-ipad": "topgrossingipadapplications",
  "new-free": "newfreeapplications",
  "new-paid": "newpaidapplications",
} as const;
export type Chart = keyof typeof CHARTS;

/** App Store category ids (genre ids) for charts. */
export const GENRES: Record<string, number> = {
  all: 0, books: 6018, business: 6000, "developer-tools": 6026, education: 6017, entertainment: 6016, finance: 6015,
  "food-drink": 6023, games: 6014, "graphics-design": 6027, "health-fitness": 6013, lifestyle: 6012, kids: 6025,
  "magazines-newspapers": 6021, medical: 6020, music: 6011, navigation: 6010, news: 6009, "photo-video": 6008,
  productivity: 6007, reference: 6006, shopping: 6024, "social-networking": 6005, sports: 6004, travel: 6003,
  utilities: 6002, weather: 6001,
};

export function searchUrl(term: string, country: string, limit: number): string {
  return `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${country.toLowerCase()}&entity=software&limit=${Math.min(200, Math.max(1, limit))}`;
}

export function lookupUrl(ids: string[], country: string, developer = false): string {
  return `https://itunes.apple.com/lookup?id=${ids.join(",")}&country=${country.toLowerCase()}&entity=software${developer ? "&limit=200" : ""}`;
}

export function chartUrl(chart: Chart, country: string, genre: number, limit: number): string {
  return `https://itunes.apple.com/${country.toLowerCase()}/rss/${CHARTS[chart]}/limit=${Math.min(200, Math.max(1, limit))}${genre ? `/genre=${genre}` : ""}/json`;
}

/** App ids from links (apps.apple.com/.../id123), "id123" or "123". Developer links are told apart. */
export function parseRef(raw: string): { kind: "app" | "developer"; id: string } | null {
  const s = raw.trim();
  const m = s.match(/\/developer\/[^/]*\/?id(\d+)/);
  if (m) return { kind: "developer", id: m[1] };
  const a = s.match(/(?:^|\/|\b)id(\d{5,12})\b/) ?? s.match(/^(\d{5,12})$/);
  return a ? { kind: "app", id: a[1] } : null;
}

export interface App {
  appId: string;
  name: string;
  bundleId: string | null;
  url: string | null;
  developer: string | null;
  developerId: string | null;
  developerUrl: string | null;
  sellerName: string | null;
  website: string | null;
  price: number | null;
  currency: string | null;
  formattedPrice: string | null;
  rating: number | null;
  ratingCount: number | null;
  ratingCurrentVersion: number | null;
  ratingCountCurrentVersion: number | null;
  genre: string | null;
  genres: string[];
  contentRating: string | null;
  version: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  updatedDate: string | null;
  sizeBytes: number | null;
  minimumOsVersion: string | null;
  languages: string[];
  description: string | null;
  icon: string | null;
  screenshots: string[];
  ipadScreenshots: string[];
  supportsIpad: boolean;
  isGameCenterEnabled: boolean;
}

const num = (v: unknown) => (typeof v === "number" ? v : v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function parseApp(r: any): App | null {
  if (!r || r.wrapperType !== "software" || !r.trackId) return null;
  return {
    appId: String(r.trackId),
    name: r.trackName ?? "",
    bundleId: r.bundleId ?? null,
    url: r.trackViewUrl ? String(r.trackViewUrl).replace(/\?.*$/, "") : null,
    developer: r.artistName ?? null,
    developerId: r.artistId ? String(r.artistId) : null,
    developerUrl: r.artistViewUrl ? String(r.artistViewUrl).replace(/\?.*$/, "") : null,
    sellerName: r.sellerName ?? null,
    website: r.sellerUrl ?? null,
    price: num(r.price),
    currency: r.currency ?? null,
    formattedPrice: r.formattedPrice ?? null,
    rating: num(r.averageUserRating),
    ratingCount: num(r.userRatingCount),
    ratingCurrentVersion: num(r.averageUserRatingForCurrentVersion),
    ratingCountCurrentVersion: num(r.userRatingCountForCurrentVersion),
    genre: r.primaryGenreName ?? null,
    genres: Array.isArray(r.genres) ? r.genres : [],
    contentRating: r.contentAdvisoryRating ?? r.trackContentRating ?? null,
    version: r.version ?? null,
    releaseNotes: r.releaseNotes ?? null,
    releaseDate: r.releaseDate ?? null,
    updatedDate: r.currentVersionReleaseDate ?? null,
    sizeBytes: num(r.fileSizeBytes),
    minimumOsVersion: r.minimumOsVersion ?? null,
    languages: Array.isArray(r.languageCodesISO2A) ? r.languageCodesISO2A : [],
    description: r.description ?? null,
    icon: r.artworkUrl512 ?? r.artworkUrl100 ?? null,
    screenshots: Array.isArray(r.screenshotUrls) ? r.screenshotUrls : [],
    ipadScreenshots: Array.isArray(r.ipadScreenshotUrls) ? r.ipadScreenshotUrls : [],
    supportsIpad: Array.isArray(r.supportedDevices) && r.supportedDevices.some((d: string) => /^iPad/i.test(d)),
    isGameCenterEnabled: !!r.isGameCenterEnabled,
  };
}

export function parseResults(body: string): App[] | null {
  try {
    const j = JSON.parse(body);
    return (j?.results ?? []).map(parseApp).filter((a: App | null): a is App => a != null);
  } catch {
    return null;
  }
}

/** App ids in chart order, with the chart's title. */
export function parseChart(body: string): { title: string | null; ids: string[] } | null {
  try {
    const f = JSON.parse(body)?.feed;
    if (!f) return null;
    const entries: any[] = Array.isArray(f.entry) ? f.entry : f.entry ? [f.entry] : [];
    return { title: f.title?.label ?? null, ids: entries.map((e) => e?.id?.attributes?.["im:id"]).filter(Boolean).map(String) };
  } catch {
    return null;
  }
}
