/**
 * Truth Social (a Mastodon-based network): profile lookup and account
 * statuses from its public API. Pure functions, tested on saved answers.
 */

export const TS = "https://truthsocial.com";

/** "@realDonaldTrump", "realDonaldTrump" or "https://truthsocial.com/@realDonaldTrump/123" -> "realDonaldTrump". */
export function handleOf(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/truthsocial\.com\/@([A-Za-z0-9_]+)/i) ?? s.match(/^@?([A-Za-z0-9_]{1,30})$/);
  return m ? m[1] : null;
}

export const urls = {
  lookup: (handle: string) => `${TS}/api/v1/accounts/lookup?acct=${encodeURIComponent(handle)}`,
  statuses: (id: string, o: { maxId?: string; excludeReplies?: boolean; onlyMedia?: boolean }) =>
    `${TS}/api/v1/accounts/${id}/statuses?limit=40${o.excludeReplies ? "&exclude_replies=true" : ""}${o.onlyMedia ? "&only_media=true" : ""}${o.maxId ? `&max_id=${o.maxId}` : ""}`,
};

/** HTML post content -> text (paragraphs on their own lines). */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();
}

export function toProfile(a: any) {
  return {
    profileId: a.id,
    username: a.username ?? a.acct ?? null,
    displayName: a.display_name || null,
    url: a.url ?? (a.username ? `${TS}/@${a.username}` : null),
    bio: htmlToText(a.note) || null,
    avatar: a.avatar ?? null,
    header: a.header ?? null,
    followers: a.followers_count ?? null,
    following: a.following_count ?? null,
    posts: a.statuses_count ?? null,
    verified: !!a.verified,
    website: a.website || null,
    location: a.location || null,
    createdAt: a.created_at ?? null,
    lastPostAt: a.last_status_at ?? null,
  };
}

export function toPost(s: any) {
  const shared = s.reblog;
  const src = shared ?? s;
  return {
    postId: s.id,
    url: s.url ?? src.url ?? null,
    createdAt: s.created_at ?? null,
    author: s.account?.username ?? null,
    authorName: s.account?.display_name ?? null,
    isRetruth: !!shared,
    originalAuthor: shared ? shared.account?.username ?? null : null,
    originalUrl: shared ? shared.url ?? null : null,
    text: htmlToText(src.content),
    html: src.content ?? null,
    language: src.language ?? null,
    isReply: !!s.in_reply_to_id,
    inReplyToId: s.in_reply_to_id ?? null,
    quoteOf: src.quote?.url ?? null,
    replies: src.replies_count ?? null,
    retruths: src.reblogs_count ?? null,
    likes: src.favourites_count ?? null,
    upvotes: src.upvotes_count ?? null,
    downvotes: src.downvotes_count ?? null,
    pinned: !!s.pinned,
    sensitive: !!src.sensitive,
    hashtags: (src.tags ?? []).map((t: any) => t.name).filter(Boolean),
    mentions: (src.mentions ?? []).map((m: any) => m.acct ?? m.username).filter(Boolean),
    media: (src.media_attachments ?? []).map((m: any) => ({ type: m.type, url: m.url, preview: m.preview_url ?? null })),
    linkUrl: src.card?.url ?? null,
    linkTitle: src.card?.title ?? null,
    editedAt: src.edited_at ?? null,
  };
}

/** Truth Social answers bot-protected requests with an HTML page (Cloudflare). Retried on another IP. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || (status === 200 && body.trimStart().startsWith("<"));
