/**
 * Apify Actor entry point -- "Substack Scraper".
 *
 * Posts from any Substack newsletter (including custom domains): title,
 * subtitle, date, authors, likes, comments, restacks, word count, preview,
 * and optionally the full text and HTML of free posts and every comment.
 * Also finds newsletters by keyword or from Substack's category leaderboards.
 * Uses Substack's public JSON API on datacenter IPs.
 *
 * MONETIZATION: pay-per-event.
 *   publication   -- one newsletter from a search or leaderboard
 *   post          -- one post (metadata and preview)
 *   post-content  -- one post with its full text (instead of `post`)
 *   comment       -- one comment or reply
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { parseArchive, parseComments, parsePost, parsePublications, postRef, publicationBase, urls, type Post } from "./substack.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["dataType", "postId", "commentId", "publicationId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/substack-scraper";
const EV_PUB = "publication";
const EV_POST = "post";
const EV_CONTENT = "post-content";
const EV_COMMENT = "comment";

interface Input {
  publications?: string[];
  postUrls?: string[];
  searchQueries?: string[];
  categories?: string[];
  maxPublicationsPerSearch?: number;
  scrapeFoundPublications?: boolean;
  maxPostsPerPublication?: number;
  postedAfter?: string;
  includeContent?: boolean;
  includeComments?: boolean;
  maxCommentsPerPost?: number;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const perPub = Math.max(1, Math.min(100_000, Math.floor(input.maxPostsPerPublication ?? 50)));
  const perSearch = Math.max(1, Math.min(1000, Math.floor(input.maxPublicationsPerSearch ?? 50)));
  const maxComments = Math.max(1, Math.floor(input.maxCommentsPerPost ?? 200));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 100_000));
  const after = input.postedAfter && !Number.isNaN(Date.parse(input.postedAfter)) ? Date.parse(input.postedAfter) : 0;
  const content = input.includeContent ?? false;
  const withComments = input.includeComments ?? false;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const pool: Client[] = [];
  const take = () => pool.pop() ?? (() => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, maxAttempts: 6, timeoutMs: 30_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  })();
  async function json<T = any>(url: string): Promise<T | null> {
    const c = take();
    try {
      return await c.fetch(url, { headers: { accept: "application/json" } }, (status, body) => {
        if (status === 404 || status === 410) return { gone: "not found" };
        if (status === 400) return { gone: "bad request" };
        try {
          return { ok: JSON.parse(body) as T };
        } catch {
          return { retry: `not JSON (HTTP ${status})` };
        }
      });
    } finally {
      pool.push(c);
    }
  }

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failures = 0;
  const reserved: Record<string, number> = { [EV_PUB]: 0, [EV_POST]: 0, [EV_CONTENT]: 0, [EV_COMMENT]: 0 };
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  function reserve(n: number, event: string): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event) - reserved[event];
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k > 0) {
      delivered += k;
      reserved[event] += k;
    }
    return k;
  }
  async function deliver(rows: Record<string, unknown>[], event: string) {
    if (!rows.length || done()) return 0;
    const k = reserve(rows.length, event);
    if (!k) return 0;
    const now = new Date().toISOString();
    const res = await Actor.pushData(rows.slice(0, k).map((r) => ({ ...r, scrapedAt: now })), event);
    reserved[event] -= k;
    if (res?.eventChargeLimitReached) budgetReached = true;
    return k;
  }
  const warn = (what: string, err: unknown) => {
    failures++;
    log.warning(`${what}: ${err instanceof Blocked ? "Substack kept refusing; try again later" : err instanceof Error ? err.message : err}`);
  };

  // Newsletters to read posts from.
  const bases = new Map<string, string>(); // base -> label
  for (const p of input.publications ?? []) {
    const b = publicationBase(p);
    if (b) bases.set(b, p.trim());
    else if (p.trim()) log.warning(`Not a Substack newsletter, skipped: ${p}`);
  }
  if (!bases.size && !input.postUrls?.length && !input.searchQueries?.length && !input.categories?.length) throw new Error('Add newsletters (e.g. "lenny" or https://www.lennysnewsletter.com), post links, keywords or categories.');
  const summary: Record<string, unknown>[] = [];

  // 1. Find newsletters: keyword search and category leaderboards.
  async function addFound(list: ReturnType<typeof parsePublications>["publications"], label: string) {
    const k = await deliver(list.map((p) => ({ dataType: "publication", ...p, searchQuery: label })), EV_PUB);
    if (input.scrapeFoundPublications) for (const p of list.slice(0, k)) if (p.url) bases.set(p.url, `${label}: ${p.name}`);
    return k;
  }
  for (const q of input.searchQueries ?? []) {
    if (!q.trim() || done()) continue;
    let n = 0;
    for (let page = 0; n < perSearch && !done(); page++) {
      try {
        // Substack's search sometimes answers an empty list for a query that has results; ask again (a new IP each time).
        let r = parsePublications(await json(urls.search(q.trim(), page)));
        for (let again = 0; !r.publications.length && again < 4; again++) {
          clients.forEach((c) => c.rotate());
          r = parsePublications(await json(urls.search(q.trim(), page)));
        }
        if (!r.publications.length) break;
        n += await addFound(r.publications.slice(0, perSearch - n), q.trim());
        if (!r.more) break;
      } catch (err) {
        warn(`search "${q}"`, err);
        break;
      }
    }
    summary.push({ source: `search: ${q.trim()}`, publications: n });
  }
  if (input.categories?.length) {
    let cats: { id: number; name: string; slug: string }[] = [];
    try {
      cats = ((await json<any[]>(urls.categories())) ?? []).map((c) => ({ id: c.id, name: c.name, slug: c.slug ?? c.canonical_name }));
    } catch (err) {
      warn("categories", err);
    }
    for (const want of input.categories) {
      const cat = cats.find((c) => c.slug === want || c.name.toLowerCase() === want.toLowerCase());
      if (!cat) {
        log.warning(`Unknown Substack category "${want}". Known: ${cats.map((c) => c.slug).join(", ")}`);
        continue;
      }
      let n = 0;
      for (let page = 0; n < perSearch && !done() && page < 20; page++) {
        try {
          const r = parsePublications(await json(urls.leaderboard(cat.id, "paid", page)));
          if (!r.publications.length) break;
          n += await addFound(r.publications.slice(0, perSearch - n), `top in ${cat.name}`);
          if (!r.more) break;
        } catch (err) {
          warn(`category ${want}`, err);
          break;
        }
      }
      summary.push({ source: `category: ${cat.name}`, publications: n });
    }
  }

  // 2. Posts: from newsletter archives and from post links.
  /** Run `f` over `items`, `limit` at a time, keeping the order. */
  async function mapLimit<T, R>(items: T[], limit: number, f: (x: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (let j = i++; j < items.length; j = i++) out[j] = await f(items[j]);
    }));
    return out;
  }

  async function deliverPosts(base: string, posts: Post[], label: string) {
    const rows: Record<string, unknown>[] = content
      ? await mapLimit(posts, 8, async (p) => {
          try {
            const full = p.slug && !done() ? parsePost(await json(urls.post(base, p.slug))) : null;
            return { dataType: "post", ...(full ?? p), publication: base, source: label };
          } catch (err) {
            warn(`${p.url}`, err);
            return { dataType: "post", ...p, publication: base, source: label };
          }
        })
      : posts.map((p) => ({ dataType: "post", ...p, publication: base, source: label }));
    const k = await deliver(rows, content ? EV_CONTENT : EV_POST);
    if (withComments) {
      await mapLimit(posts.slice(0, k).filter((p) => p.comments), 8, async (p) => {
        if (done()) return;
        try {
          const cs = parseComments(await json(urls.comments(base, p.postId))).slice(0, maxComments);
          await deliver(cs.map((c) => ({ dataType: "comment", ...c, postTitle: p.title, postUrl: p.url, publication: base })), EV_COMMENT);
        } catch (err) {
          warn(`comments ${p.url}`, err);
        }
      });
    }
    return k;
  }

  async function onePublication(base: string, label: string) {
    let n = 0, cursor: string | undefined, pages = 0;
    while (n < perPub && !done()) {
      let page;
      try {
        page = parseArchive(await json(urls.archive(base, cursor)));
      } catch (err) {
        warn(label, err);
        break;
      }
      if (!page) {
        if (!pages) log.warning(`${label}: not a Substack newsletter, or it has no public archive.`);
        break;
      }
      pages++;
      let posts = page.posts;
      const tooOld = after ? posts.findIndex((p) => p.publishedAt && Date.parse(p.publishedAt) < after) : -1;
      if (tooOld >= 0) posts = posts.slice(0, tooOld);
      n += await deliverPosts(base, posts.slice(0, perPub - n), label);
      if (tooOld >= 0 || !page.nextCursor || !page.posts.length) break;
      cursor = page.nextCursor;
    }
    summary.push({ source: label, publication: base, posts: n });
    log.info(`${label}: ${n} posts.`);
  }

  for (const u of input.postUrls ?? []) {
    if (done()) break;
    const ref = postRef(u);
    if (!ref) {
      log.warning(`Not a Substack post link (…/p/…), skipped: ${u}`);
      continue;
    }
    try {
      const full = parsePost(await json(urls.post(ref.base, ref.slug)));
      if (!full) {
        log.warning(`Post not found: ${u}`);
        continue;
      }
      const { text, html, ...meta } = full;
      await deliverPosts(ref.base, [meta], u);
    } catch (err) {
      warn(u, err);
    }
  }

  const queue = [...bases.entries()];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let e = queue.shift(); e && !done(); e = queue.shift()) {
        await onePublication(e[0], e[1]);
        await Actor.setStatusMessage(`${delivered} rows so far, ${queue.length} newsletters to go.`);
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", { rows: delivered, failures, sources: summary, requests, ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), stoppedBecause, finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} rows (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && failures) throw new Error("Nothing could be collected from Substack. Check the newsletters or try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} rows. ${REVIEW_ASK}` : "Nothing found.");
}
