/**
 * Reads YouTube comment pages from the web client's /next answers.
 * Mapped against live answers, Nov 2026 (test/fixtures).
 *
 * - The video's /next answer holds a "comment-item-section" with the token
 *   for the first comment page, plus the video title.
 * - A comment page lists commentThreadRenderer items (top-level comments, each
 *   with a reply token when it has replies) or commentViewModel items (reply
 *   pages), and ends with the next page's token. The comment text, author,
 *   likes and reply count sit in frameworkUpdates mutations
 *   (commentEntityPayload), joined by commentId; hearts sit in
 *   engagementToolbarStateEntityPayload, joined by toolbarStateKey.
 * - The first page's header has the comment count and the Top / Newest tokens.
 */

export interface Comment {
  commentId: string;
  text: string;
  author: string | null;
  authorChannelId: string | null;
  authorAvatar: string | null;
  authorIsVerified: boolean;
  authorIsChannelOwner: boolean;
  likeCount: number | null;
  likeCountText: string | null;
  replyCount: number;
  publishedTimeText: string | null;
  isEdited: boolean;
  isPinned: boolean;
  isHearted: boolean;
  replyLevel: number;
}

export interface CommentPage {
  comments: Comment[];
  /** Reply tokens by top-level comment id. */
  replyTokens: Map<string, string>;
  next: string | null;
  totalText: string | null;
  sortTokens: { top?: string; newest?: string };
}

const tokenOf = (o: any): string | undefined =>
  o?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token ??
  o?.continuationItemRenderer?.button?.buttonRenderer?.command?.continuationCommand?.token;

function* walk(o: any): Generator<any> {
  if (Array.isArray(o)) for (const x of o) yield* walk(x);
  else if (o && typeof o === "object") {
    yield o;
    for (const v of Object.values(o)) if (v && typeof v === "object") yield* walk(v);
  }
}

/** The first comment page's token, and the title, from a video's /next answer. Null token = comments off or none. */
export function commentsEntry(answer: any): { token: string | null; title: string | null } {
  let token: string | null = null;
  let title: string | null = null;
  for (const o of walk(answer)) {
    if (!token && o.itemSectionRenderer?.sectionIdentifier === "comment-item-section") {
      token = (o.itemSectionRenderer.contents ?? []).map(tokenOf).find(Boolean) ?? null;
    }
    if (!title && o.videoPrimaryInfoRenderer?.title) title = (o.videoPrimaryInfoRenderer.title.runs ?? []).map((r: any) => r.text).join("") || null;
    if (token && title) break;
  }
  return { token, title };
}

/** "12K" -> 12000, "1.2M" -> 1200000, "706" -> 706, "" -> 0. */
export function countFromText(s: string | null | undefined): number | null {
  if (s == null) return null;
  const t = String(s).trim().replace(/,/g, "");
  if (!t) return 0;
  const m = t.match(/^([\d.]+)\s*([KMB])?$/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

export function parseCommentPage(answer: any): CommentPage {
  const entities = new Map<string, any>();
  const hearts = new Map<string, string>();
  for (const m of answer?.frameworkUpdates?.entityBatchUpdate?.mutations ?? []) {
    const c = m?.payload?.commentEntityPayload;
    if (c?.properties?.commentId) entities.set(c.properties.commentId, c);
    const t = m?.payload?.engagementToolbarStateEntityPayload;
    if (t?.key) hearts.set(t.key, t.heartState);
  }
  const items: any[] = [];
  let totalText: string | null = null;
  const sortTokens: CommentPage["sortTokens"] = {};
  for (const ep of [...(answer?.onResponseReceivedEndpoints ?? []), ...(answer?.onResponseReceivedActions ?? [])]) {
    const body = ep?.reloadContinuationItemsCommand ?? ep?.appendContinuationItemsAction;
    for (const it of body?.continuationItems ?? []) {
      const h = it?.commentsHeaderRenderer;
      if (h) {
        // "29,445" of ["29,445", " Comments"].
        totalText = h.countText?.runs?.[0]?.text ?? h.commentsCount?.simpleText ?? null;
        for (const s of h.sortMenu?.sortFilterSubMenuRenderer?.subMenuItems ?? []) {
          const tok = s?.serviceEndpoint?.continuationCommand?.token;
          if (/^top/i.test(s?.title ?? "")) sortTokens.top = tok;
          else if (/^newest/i.test(s?.title ?? "")) sortTokens.newest = tok;
        }
        continue;
      }
      items.push(it);
    }
  }
  const comments: Comment[] = [];
  const replyTokens = new Map<string, string>();
  let next: string | null = null;
  for (const it of items) {
    const vm = it?.commentThreadRenderer?.commentViewModel?.commentViewModel ?? it?.commentViewModel;
    if (!vm) {
      const t = tokenOf(it);
      if (t) next = t;
      continue;
    }
    const e = entities.get(vm.commentId);
    if (!e) continue;
    const p = e.properties ?? {};
    const a = e.author ?? {};
    const tb = e.toolbar ?? {};
    const published = p.publishedTime ?? null;
    comments.push({
      commentId: p.commentId,
      text: p.content?.content ?? "",
      author: a.displayName ?? null,
      authorChannelId: a.channelId ?? null,
      authorAvatar: a.avatarThumbnailUrl ?? null,
      authorIsVerified: !!a.isVerified,
      authorIsChannelOwner: !!a.isCreator,
      likeCount: countFromText(tb.likeCountNotliked),
      likeCountText: String(tb.likeCountNotliked ?? "").trim() || "0",
      replyCount: countFromText(tb.replyCount) ?? 0,
      publishedTimeText: published ? String(published).replace(/\s*\(edited\)\s*$/, "") : null,
      isEdited: /\(edited\)/.test(String(published ?? "")),
      isPinned: !!vm.pinnedText,
      isHearted: hearts.get(p.toolbarStateKey ?? vm.toolbarStateKey) === "TOOLBAR_HEART_STATE_HEARTED",
      replyLevel: Number(p.replyLevel ?? 0),
    });
    const rt = (it?.commentThreadRenderer?.replies?.commentRepliesRenderer?.contents ?? []).map(tokenOf).find(Boolean);
    if (rt) replyTokens.set(p.commentId, rt);
  }
  return { comments, replyTokens, next, totalText, sortTokens };
}
