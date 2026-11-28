/**
 * Substack: URLs and parsers for its public JSON API (publication archive,
 * single posts, comments, publication search, category leaderboards).
 * Pure functions, tested on saved answers.
 */

export const SUBSTACK = "https://substack.com";

/** A newsletter's base URL from "lenny", "lenny.substack.com" or "https://www.lennysnewsletter.com/p/x". */
export function publicationBase(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^[a-z0-9-]+$/i.test(s)) return `https://${s.toLowerCase()}.substack.com`;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!u.hostname.includes(".")) return null;
    if (u.hostname === "substack.com" || u.hostname === "www.substack.com") {
      // substack.com/@handle profiles have no archive of their own
      return null;
    }
    return `https://${u.hostname.toLowerCase()}`;
  } catch {
    return null;
  }
}

/** A post link (…/p/<slug>) -> its publication and slug. */
export function postRef(raw: string): { base: string; slug: string } | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    const slug = u.pathname.match(/^\/p\/([^/?#]+)/)?.[1];
    if (!slug) return null;
    const base = publicationBase(u.origin);
    return base ? { base, slug } : null;
  } catch {
    return null;
  }
}

export const urls = {
  archive: (base: string, cursor?: string, limit = 25) => `${base}/api/v1/archive?sort=new&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
  post: (base: string, slug: string) => `${base}/api/v1/posts/${encodeURIComponent(slug)}`,
  comments: (base: string, postId: number | string) => `${base}/api/v1/post/${postId}/comments?all_comments=true&sort=best_first`,
  search: (q: string, page: number) => `${SUBSTACK}/api/v1/publication/search?query=${encodeURIComponent(q)}&page=${page}`,
  categories: () => `${SUBSTACK}/api/v1/categories`,
  leaderboard: (id: number, kind: "paid" | "trending", page: number) => `${SUBSTACK}/api/v1/category/public/${id}/${kind}?page=${page}`,
};

/** HTML -> readable plain text (paragraphs, list items and headings on their own lines). */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const t = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>\s*/gi, "- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h\d|blockquote|pre|figure|figcaption|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&#8217;/g, "’").replace(/&#8220;/g, "“").replace(/&#8221;/g, "”")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/^[-–—\s]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t || null;
}

export interface Post {
  postId: number;
  title: string | null;
  subtitle: string | null;
  url: string | null;
  slug: string | null;
  publishedAt: string | null;
  audience: string | null;
  isPaid: boolean;
  type: string | null;
  authors: string[];
  section: string | null;
  tags: string[];
  wordCount: number | null;
  likes: number | null;
  comments: number | null;
  restacks: number | null;
  coverImage: string | null;
  podcastUrl: string | null;
  podcastDuration: number | null;
  previewText: string | null;
  publicationId: number | null;
}

export function toPost(p: any): Post {
  return {
    postId: p.id,
    title: p.title ?? null,
    subtitle: p.subtitle || p.description || null,
    url: p.canonical_url ?? null,
    slug: p.slug ?? null,
    publishedAt: p.post_date ?? null,
    audience: p.audience ?? null,
    isPaid: p.audience === "only_paid" || p.audience === "founding",
    type: p.type ?? null,
    authors: (p.publishedBylines ?? []).map((b: any) => b.name).filter(Boolean),
    section: p.section_name ?? null,
    tags: (p.postTags ?? []).map((t: any) => t.name).filter(Boolean),
    wordCount: p.wordcount ?? null,
    likes: p.reaction_count ?? null,
    comments: p.comment_count ?? null,
    restacks: p.restacks ?? null,
    coverImage: p.cover_image ?? null,
    podcastUrl: p.podcast_url || null,
    podcastDuration: p.podcast_duration ?? null,
    previewText: p.truncated_body_text ?? null,
    publicationId: p.publication_id ?? null,
  };
}

export function parseArchive(j: any): { posts: Post[]; nextCursor: string | null } | null {
  if (Array.isArray(j)) return { posts: j.map(toPost), nextCursor: null };
  if (!j || !Array.isArray(j.posts)) return null;
  return { posts: j.posts.map(toPost), nextCursor: j.nextCursor ?? null };
}

/** A full post: metadata plus its text and HTML (paid posts give only the free preview). */
export function parsePost(j: any) {
  if (!j?.id) return null;
  return { ...toPost(j), text: htmlToText(j.body_html), html: j.body_html ?? null };
}

export interface Comment {
  commentId: number;
  postId: number | null;
  parentId: number | null;
  depth: number;
  author: string | null;
  authorHandle: string | null;
  body: string | null;
  likes: number | null;
  replies: number | null;
  date: string | null;
  edited: boolean;
}

export function parseComments(j: any): Comment[] {
  const out: Comment[] = [];
  const walk = (list: any[], parent: number | null, depth: number) => {
    for (const c of list ?? []) {
      if (!c?.id || c.deleted) continue;
      out.push({ commentId: c.id, postId: c.post_id ?? null, parentId: parent, depth, author: c.name ?? null, authorHandle: c.handle ?? null, body: c.body ?? null, likes: c.reaction_count ?? null, replies: c.children_count ?? null, date: c.date ?? null, edited: !!c.edited_at });
      walk(c.children ?? [], c.id, depth + 1);
    }
  };
  walk(j?.comments ?? [], null, 0);
  return out;
}

export function toPublication(p: any) {
  const base = p.custom_domain ? `https://${p.custom_domain}` : p.base_url ?? (p.subdomain ? `https://${p.subdomain}.substack.com` : null);
  return {
    publicationId: p.id ?? null,
    name: p.name ?? null,
    url: base,
    subdomain: p.subdomain ?? null,
    description: p.hero_text || null,
    authorName: p.author_name ?? null,
    authorHandle: p.author_handle ?? null,
    authorBio: p.author_bio ?? null,
    logo: p.logo_url ?? null,
    language: p.language ?? null,
    type: p.type ?? null,
    paidSubscriptions: p.payments_state === "enabled",
    subscribers: p.rankingDetailFreeIncluded ?? null,
    paidSubscribers: p.rankingDetail ?? null,
    createdAt: p.created_at ?? null,
    firstPostDate: p.first_post_date ?? null,
    twitter: p.twitter_screen_name ?? null,
  };
}

export function parsePublications(j: any) {
  const list = j?.results ?? j?.publications ?? [];
  return { publications: list.map(toPublication), more: !!j?.more, title: j?.title ?? null };
}
