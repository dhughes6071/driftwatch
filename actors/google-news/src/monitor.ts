/**
 * "Only new articles" for scheduled runs: each search remembers the article ids it has
 * delivered, in a named key-value store in the caller's own Apify account.
 * The record key comes from the search's settings, so changing any setting
 * starts a new history. Only delivered articles are remembered: articles cut off by a
 * limit are still new next time. (Copied from google-ads-transparency via google-play-reviews.)
 */
import { createHash } from "node:crypto";

export const MONITOR_STORE = "google-news-monitor";
export const KEEP_DAYS = 400;
export const MAX_ENTRIES = 200_000;

export function monitorKey(parts: unknown, name: string | undefined): string {
  const label = (name ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `${label || "search"}-${createHash("sha256").update(JSON.stringify(parts) + "|" + label).digest("hex").slice(0, 16)}`;
}

export interface MonitorState {
  seen: Record<string, string>;
  lastRunAt: string;
  runs: number;
}

export class SeenIds {
  private seen: Map<string, string>;
  constructor(state: MonitorState | null, now = new Date()) {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    this.seen = new Map(Object.entries(state?.seen ?? {}).filter(([, at]) => at >= cutoff));
  }
  get size() {
    return this.seen.size;
  }
  has(id: string) {
    return this.seen.has(id);
  }
  add(id: string, at: string) {
    this.seen.set(id, at);
  }
  toState(prev: MonitorState | null, now = new Date()): MonitorState {
    let entries = [...this.seen.entries()];
    if (entries.length > MAX_ENTRIES) entries = entries.sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, MAX_ENTRIES);
    return { seen: Object.fromEntries(entries), lastRunAt: now.toISOString(), runs: (prev?.runs ?? 0) + 1 };
  }
}
