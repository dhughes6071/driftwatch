/**
 * Pinterest's public resource API (the calls pinterest.com makes for logged-out
 * visitors), mapped Nov 2026 (test/fixtures):
 *   /resource/BaseSearchResource/get   search (scope "pins"), ~25-50 per page
 *   /resource/BoardResource/get        a board by username + slug -> its id
 *   /resource/BoardFeedResource/get    a board's pins
 *   /resource/UserResource/get         a profile
 *   /resource/UserActivityPinsResource a profile's own pins
 * Paging: the answer's resource.options.bookmarks goes into the next request.
 * Logged-out visitors get opaque pin ids ("e1_..."); they still work in pin links.
 */

export const HANDLERS = {
  search: "www/search/[scope].js",
  user: "www/[username].js",
  board: "www/[username]/[slug].js",
} as const;

export function resourceUrl(name: string, options: Record<string, unknown>, sourceUrl: string): string {
  return `https://www.pinterest.com/resource/${name}/get/?source_url=${encodeURIComponent(sourceUrl)}&data=${encodeURIComponent(JSON.stringify({ options, context: {} }))}`;
}

export type Target = { kind: "profile"; username: string; input: string } | { kind: "board"; username: string; slug: string; input: string };

const RESERVED = new Set(["search", "pin", "ideas", "today", "business", "about", "_", "settings", "explore", "resource", "categories", "videos", "shopping"]);

/** Profile links (pinterest.com/user/), board links (pinterest.com/user/board/), or bare usernames. */
export function parseTarget(raw: string): Target | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^@?[\w.-]{2,30}$/.test(input) && !input.includes(".")) return { kind: "profile", username: input.replace(/^@/, ""), input };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (!/(^|\.)pinterest\.[a-z.]+$/.test(u.hostname) && u.hostname !== "pin.it") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (!parts.length || RESERVED.has(parts[0])) return null;
  if (parts.length === 1 || (parts.length === 2 && parts[1].startsWith("_"))) return { kind: "profile", username: parts[0], input };
  return { kind: "board", username: parts[0], slug: parts[1], input };
}

export interface Pin {
  pinId: string;
  url: string;
  title: string | null;
  description: string | null;
  altText: string | null;
  link: string | null;
  domain: string | null;
  productName: string | null;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  isVideo: boolean;
  isPromoted: boolean;
  createdAt: string | null;
  reactions: number | null;
  dominantColor: string | null;
  pinnerUsername: string | null;
  pinnerName: string | null;
  pinnerFollowers: number | null;
  boardName: string | null;
  boardUrl: string | null;
  boardPins: number | null;
}

const num = (v: unknown) => (typeof v === "number" ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function parsePin(p: any): Pin | null {
  if (!p || p.type !== "pin" || !p.id) return null;
  const reactions = p.reaction_counts && typeof p.reaction_counts === "object" ? Object.values(p.reaction_counts).reduce((a: number, b: any) => a + (Number(b) || 0), 0) : null;
  const img = p.images?.orig ?? p.images?.["736x"] ?? null;
  const boardUrl = str(p.board?.url);
  return {
    pinId: String(p.id),
    url: `https://www.pinterest.com/pin/${p.id}/`,
    title: str(p.title) ?? str(p.grid_title),
    description: str(p.description),
    altText: str(p.auto_alt_text) ?? str(p.seo_alt_text),
    link: str(p.link),
    domain: str(p.domain),
    productName: str(p.rich_summary?.display_name),
    imageUrl: img?.url ?? null,
    imageWidth: num(img?.width),
    imageHeight: num(img?.height),
    isVideo: !!p.videos || !!p.story_pin_data?.pages?.some?.((pg: any) => pg?.blocks?.some?.((b: any) => b?.video)),
    isPromoted: !!p.is_promoted,
    createdAt: p.created_at ? new Date(p.created_at).toISOString() : null,
    reactions: typeof reactions === "number" ? reactions : null,
    dominantColor: str(p.dominant_color),
    pinnerUsername: str(p.pinner?.username),
    pinnerName: str(p.pinner?.full_name),
    pinnerFollowers: num(p.pinner?.follower_count),
    boardName: str(p.board?.name),
    boardUrl: boardUrl ? `https://www.pinterest.com${boardUrl}` : null,
    boardPins: num(p.board?.pin_count),
  };
}

/** Pins and the next-page bookmark from any pin-list answer. */
export function parsePinList(body: string): { pins: Pin[]; bookmark: string | null } | null {
  let j: any;
  try {
    j = JSON.parse(body);
  } catch {
    return null;
  }
  const d = j?.resource_response?.data;
  const list: any[] = Array.isArray(d) ? d : Array.isArray(d?.results) ? d.results : [];
  const bm = j?.resource?.options?.bookmarks?.[0] ?? j?.resource_response?.bookmark ?? null;
  return {
    pins: list.map(parsePin).filter((p): p is Pin => p != null),
    bookmark: typeof bm === "string" && bm && bm !== "-end-" ? bm : null,
  };
}

export interface Profile {
  username: string;
  url: string;
  name: string | null;
  about: string | null;
  followers: number | null;
  following: number | null;
  pins: number | null;
  boards: number | null;
  monthlyViews: number | null;
  website: string | null;
  domain: string | null;
  domainVerified: boolean;
  country: string | null;
  imageUrl: string | null;
  isVerifiedMerchant: boolean;
}

export function parseProfile(body: string): Profile | null {
  let d: any;
  try {
    d = JSON.parse(body)?.resource_response?.data;
  } catch {
    return null;
  }
  if (!d?.username) return null;
  return {
    username: d.username,
    url: `https://www.pinterest.com/${d.username}/`,
    name: str(d.full_name),
    about: str(d.about),
    followers: num(d.follower_count),
    following: num(d.following_count),
    pins: num(d.pin_count),
    boards: num(d.board_count),
    monthlyViews: num(d.profile_views),
    website: str(d.website_url),
    domain: str(d.domain_url),
    domainVerified: !!d.domain_verified,
    country: str(d.country),
    imageUrl: str(d.image_xlarge_url) ?? str(d.image_large_url),
    isVerifiedMerchant: !!d.is_verified_merchant,
  };
}

export function parseBoardId(body: string): { id: string; name: string | null; pinCount: number | null; followers: number | null } | null {
  try {
    const d = JSON.parse(body)?.resource_response?.data;
    return d?.id ? { id: String(d.id), name: str(d.name), pinCount: num(d.pin_count), followers: num(d.follower_count) } : null;
  } catch {
    return null;
  }
}
