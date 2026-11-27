/**
 * Video details from YouTube's own answers, mapped against live answers,
 * Nov 2026 (test/fixtures):
 *  - the web /next answer (watch page data): upload date, exact views and
 *    likes, comment count, channel name, subscribers and verified badge;
 *  - the Android app's /player answer: duration, tags, full description,
 *    channel id, live status.
 * Plus the search filter encoder (the `sp` parameter YouTube's own search uses).
 */

function find(o: any, key: string): any {
  if (Array.isArray(o)) {
    for (const x of o) {
      const r = find(x, key);
      if (r !== undefined) return r;
    }
  } else if (o && typeof o === "object") {
    if (key in o) return o[key];
    for (const v of Object.values(o)) {
      const r = find(v, key);
      if (r !== undefined) return r;
    }
  }
  return undefined;
}

const text = (t: any): string | null => t?.simpleText ?? t?.content ?? (Array.isArray(t?.runs) ? t.runs.map((r: any) => r.text).join("") : null);

/** "12K" -> 12000, "2.22M" -> 2220000, "49,497,873" -> 49497873. Rounded counts stay rounded. */
export function parseCount(s: string | null | undefined): number | null {
  if (s == null) return null;
  const m = String(s).replace(/,/g, "").match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return /\bno\b/i.test(String(s)) ? 0 : null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** "Mar 7, 2008", "Streamed live on Sep 10, 2026", "Premiered Jan 2, 2025" -> "2008-03-07". */
export function parseDate(s: string | null | undefined): string | null {
  const m = String(s ?? "").match(/\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})\b/);
  if (!m || !MONTHS[m[1].toLowerCase()]) return null;
  return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

export interface WatchInfo {
  title: string | null;
  publishedDate: string | null;
  dateText: string | null;
  viewCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
  commentCountText: string | null;
  channelName: string | null;
  channelId: string | null;
  channelHandle: string | null;
  channelSubscribers: number | null;
  channelSubscribersText: string | null;
  channelVerified: boolean;
  description: string | null;
  isLive: boolean;
}

export function parseWatch(next: any): WatchInfo | null {
  const p1 = find(next, "videoPrimaryInfoRenderer");
  const p2 = find(next, "videoSecondaryInfoRenderer");
  if (!p1 && !p2) return null;
  const owner = p2?.owner?.videoOwnerRenderer;
  const like = find(next, "likeButtonViewModel")?.likeButtonViewModel?.toggleButtonViewModel?.toggleButtonViewModel?.defaultButtonViewModel?.buttonViewModel;
  // "like this video along with 581,707 other people" is exact; the button title ("581K") is rounded.
  const likeExact = String(like?.accessibilityText ?? "").match(/along with ([\d,]+)/)?.[1];
  const commentsHeader = (() => {
    const panels = next?.engagementPanels ?? [];
    for (const p of panels) {
      const r = p?.engagementPanelSectionListRenderer;
      if (r?.panelIdentifier === "engagement-panel-comments-section" || r?.targetId === "engagement-panel-comments-section") return text(r?.header?.engagementPanelTitleHeaderRenderer?.contextualInfo);
    }
    return null;
  })();
  const dateText = text(p1?.dateText);
  const canonical = owner?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl as string | undefined;
  const badges: string[] = (owner?.badges ?? []).map((b: any) => b?.metadataBadgeRenderer?.tooltip ?? b?.metadataBadgeRenderer?.style ?? "");
  const views = text(p1?.viewCount?.videoViewCountRenderer?.viewCount);
  return {
    title: text(p1?.title),
    publishedDate: parseDate(dateText),
    dateText,
    viewCount: views && /\d/.test(views) ? parseCount(views) : null,
    likeCount: likeExact ? Number(likeExact.replace(/,/g, "")) : null,
    commentCount: parseCount(commentsHeader),
    commentCountText: commentsHeader,
    channelName: text(owner?.title),
    channelId: owner?.navigationEndpoint?.browseEndpoint?.browseId ?? null,
    channelHandle: canonical?.startsWith("/@") ? canonical.slice(1) : null,
    channelSubscribers: parseCount(text(owner?.subscriberCountText)),
    channelSubscribersText: text(owner?.subscriberCountText),
    channelVerified: badges.some((b) => /verified/i.test(b)),
    description: text(p2?.attributedDescription) ?? text(p2?.description),
    isLive: !!p1?.viewCount?.videoViewCountRenderer?.isLive,
  };
}

export function formatDuration(sec: number | null): string | null {
  if (sec == null) return null;
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function hashtags(description: string | null): string[] {
  return [...new Set([...(description ?? "").matchAll(/(?:^|\s)#([\p{L}\p{N}_]{2,})/gu)].map((m) => `#${m[1]}`))];
}

// ---------- search filters ----------

export type SearchSort = "relevance" | "date" | "views" | "rating";
export type UploadDate = "any" | "hour" | "today" | "week" | "month" | "year";
export type Length = "any" | "under4" | "4to20" | "over20";

const varint = (n: number) => {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
};
const field = (no: number, val: number) => [...varint((no << 3) | 0), ...varint(val)];

/**
 * YouTube's search `sp` parameter: field 1 = sort, field 2 = filters
 * {1: upload date, 2: type (1 = video), 3: length}. Always videos only.
 * Checked against the values YouTube's own filter menu produces
 * ("EgIQAQ==" videos, "CAISAhAB" newest videos, "EgQIAxAB" this week).
 */
export function searchParams(sort: SearchSort, date: UploadDate, length: Length): string {
  const sortNo = { relevance: 0, rating: 1, date: 2, views: 3 }[sort] ?? 0;
  const dateNo = { any: 0, hour: 1, today: 2, week: 3, month: 4, year: 5 }[date] ?? 0;
  const lenNo = { any: 0, under4: 1, over20: 2, "4to20": 3 }[length] ?? 0;
  const filters = [...(dateNo ? field(1, dateNo) : []), ...field(2, 1), ...(lenNo ? field(3, lenNo) : [])];
  const bytes = [...(sortNo ? field(1, sortNo) : []), ...varint((2 << 3) | 2), ...varint(filters.length), ...filters];
  return Buffer.from(bytes).toString("base64");
}

/** "3 weeks ago" -> about 21 days; null when it isn't a relative age. */
export function approxAgeDays(s: string | undefined): number | null {
  const m = String(s ?? "").match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return null;
  const per: Record<string, number> = { second: 0, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 };
  return Number(m[1]) * per[m[2].toLowerCase()];
}
