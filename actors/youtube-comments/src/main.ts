/**
 * Apify Actor entry point -- "YouTube Comments Scraper".
 *
 * One row per comment (and per reply, when asked): text, author, likes,
 * reply count, age, pinned / hearted / edited flags, with the video's title.
 * Takes video, Shorts, channel, playlist and @handle links, or search terms.
 *
 * Shares src/client.ts and src/parse.ts with actors/youtube-transcripts
 * (kept identical by test/sync.test.ts).
 *
 * MONETIZATION: pay-per-event, `comment` per row delivered.
 */
import { Actor, log } from "apify";
import { Blocked, YouTubeClient } from "./client.ts";
import { commentsEntry, parseCommentPage, type Comment } from "./comments.ts";
import { channelInfo, listVideos, parseTarget, type ListedVideo, type Target } from "./parse.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["commentId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/youtube-comments-scraper";
const EVENT = "comment";
const WORKERS = 6;
const CHANNEL_TABS: Record<string, string> = {
  videos: "EgZ2aWRlb3PyBgQKAjoA",
  shorts: "EgZzaG9ydHPyBgUKA5oBAA==",
  streams: "EgdzdHJlYW1z8gYECgJ6AA==",
};
const SEARCH_VIDEOS = "EgIQAQ==";

interface Input {
  urls?: (string | { url?: string })[];
  searchQueries?: string[];
  maxVideosPerSource?: number;
  channelContent?: "videos" | "shorts" | "streams" | "all";
  maxCommentsPerVideo?: number;
  sort?: "top" | "newest";
  includeReplies?: boolean;
  maxRepliesPerComment?: number;
  keywords?: string[];
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

interface Job {
  videoId: string;
  source: string;
  listed?: ListedVideo;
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
  const rawUrls = (input.urls ?? []).map((u) => (typeof u === "string" ? u : u?.url ?? "")).map((s) => s.trim()).filter(Boolean);
  const queries = (input.searchQueries ?? []).map((q) => q.trim()).filter(Boolean);
  if (!rawUrls.length && !queries.length) throw new Error("Add at least one YouTube link or search term.");
  const targets: Target[] = [];
  for (const u of rawUrls) {
    const t = parseTarget(u);
    if (t) targets.push(t);
    else log.warning(`Not a YouTube video, Short, channel or playlist link, skipped: ${u}`);
  }
  const perSource = Math.max(1, Math.min(5000, Math.floor(input.maxVideosPerSource ?? 10)));
  const perVideo = Math.max(1, Math.floor(input.maxCommentsPerVideo ?? 100));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const sort = input.sort === "newest" ? "newest" : "top";
  const withReplies = input.includeReplies ?? false;
  const perThread = Math.max(1, Math.floor(input.maxRepliesPerComment ?? 20));
  const keywords = (input.keywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  const tabs = input.channelContent === "all" ? ["videos", "shorts", "streams"] : [input.channelContent && CHANNEL_TABS[input.channelContent] ? input.channelContent : "videos"];

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: YouTubeClient[] = [];
  const client = () => {
    const c = new YouTubeClient({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Pushes rows within maxResults and the run's cost limit; counts from the budget check (owner runs report chargedCount 0). */
  async function push(rows: Record<string, unknown>[]): Promise<number> {
    let n = Math.min(rows.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: workers push at the same moment.
    delivered += n;
    const res = await Actor.pushData(rows.slice(0, n), EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  // 1. Expand channels, playlists and searches into videos.
  const jobs: Job[] = [];
  const queued = new Set<string>();
  const add = (videoId: string, source: string, listed?: ListedVideo) => {
    if (queued.has(videoId)) return;
    queued.add(videoId);
    jobs.push({ videoId, source, listed });
  };
  const sources: Record<string, unknown>[] = [];
  const lister = client();
  async function collect(source: string, first: () => Promise<any>, next: (token: string) => Promise<any>) {
    let answer = await first();
    let n = 0;
    for (let page = 0; page < 200 && n < perSource && !outOfTime(); page++) {
      const { videos, next: token } = listVideos(answer);
      for (const v of videos) {
        if (n >= perSource) break;
        if (!queued.has(v.videoId)) n++;
        add(v.videoId, source, v);
      }
      if (!token || n >= perSource) break;
      answer = await next(token);
    }
    return n;
  }
  for (const t of targets) {
    if (done()) break;
    try {
      if (t.kind === "video") {
        add(t.id, t.input);
        continue;
      }
      if (t.kind === "playlist") {
        const n = await collect(t.input, () => lister.browse({ browseId: `VL${t.id}` }), (c) => lister.browse({ continuation: c }));
        sources.push({ source: t.input, type: "playlist", videos: n });
        continue;
      }
      const channelId = t.kind === "channel" ? t.id : await lister.resolveChannel(t.url);
      if (!channelId) {
        log.warning(`Couldn't find the channel for ${t.input}; skipped.`);
        sources.push({ source: t.input, type: "channel", error: "channel not found" });
        continue;
      }
      let total = 0;
      for (const tab of tabs) {
        let name: string | undefined;
        total += await collect(t.input, async () => {
          const a = await lister.browse({ browseId: channelId, params: CHANNEL_TABS[tab] });
          name = channelInfo(a).channelName;
          return a;
        }, (c) => lister.browse({ continuation: c }));
        log.info(`Channel ${name ?? channelId} (${tab}): ${total} videos so far.`);
      }
      sources.push({ source: t.input, type: "channel", channelId, videos: total });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Skipped ${t.input}: ${msg}`);
      sources.push({ source: t.input, error: msg });
    }
  }
  for (const q of queries) {
    if (done()) break;
    try {
      const n = await collect(`search: ${q}`, () => lister.search({ query: q, params: SEARCH_VIDEOS }), (c) => lister.search({ continuation: c }));
      sources.push({ source: `search: ${q}`, type: "search", videos: n });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Search "${q}" failed: ${msg}`);
      sources.push({ source: `search: ${q}`, error: msg });
    }
  }
  log.info(`${jobs.length} videos to read.`);

  // 2. Comments.
  const videos: Record<string, unknown>[] = [];
  const matches = (c: Comment) => !keywords.length || keywords.some((k) => c.text.toLowerCase().includes(k));

  async function one(c: YouTubeClient, job: Job) {
    const entry = commentsEntry(await c.next({ videoId: job.videoId }));
    const title = entry.title ?? job.listed?.title ?? null;
    if (!entry.token) {
      log.info(`${title ?? job.videoId}: comments are turned off or there are none.`);
      videos.push({ videoId: job.videoId, title, comments: 0, note: "comments off or none" });
      return;
    }
    let got = 0;
    let totalText: string | null = null;
    const row = (cm: Comment, parentId: string | null) => ({
      videoId: job.videoId,
      videoTitle: title,
      videoUrl: `https://www.youtube.com/watch?v=${job.videoId}`,
      source: job.source,
      ...cm,
      isReply: parentId != null,
      parentCommentId: parentId,
      authorChannelUrl: cm.authorChannelId ? `https://www.youtube.com/channel/${cm.authorChannelId}` : null,
      commentUrl: `https://www.youtube.com/watch?v=${job.videoId}&lc=${cm.commentId}`,
      scrapedAt: new Date().toISOString(),
    });
    let page = parseCommentPage(await c.next({ continuation: entry.token }));
    totalText = page.totalText;
    if (sort === "newest" && page.sortTokens.newest) page = parseCommentPage(await c.next({ continuation: page.sortTokens.newest }));
    for (let n = 0; n < 5000 && got < perVideo && !done(); n++) {
      const rows: Record<string, unknown>[] = [];
      for (const cm of page.comments) {
        if (got + rows.length >= perVideo) break;
        if (matches(cm)) rows.push(row(cm, null));
        const rt = withReplies && cm.replyCount > 0 ? page.replyTokens.get(cm.commentId) : undefined;
        if (!rt) continue;
        // Replies, in YouTube's order, up to the per-comment cap.
        let token: string | null = rt;
        let replies = 0;
        while (token && replies < perThread && got + rows.length < perVideo && !done()) {
          const rp = parseCommentPage(await c.next({ continuation: token }));
          for (const r of rp.comments) {
            if (replies >= perThread || got + rows.length >= perVideo) break;
            replies++;
            if (matches(r)) rows.push(row(r, cm.commentId));
          }
          token = rp.next;
        }
      }
      got += await push(rows);
      if (!page.next || got >= perVideo || done()) break;
      page = parseCommentPage(await c.next({ continuation: page.next }));
      if (!page.comments.length && !page.next) break;
    }
    videos.push({ videoId: job.videoId, title, commentsOnVideo: totalText, delivered: got });
    log.info(`${title ?? job.videoId}: ${got} comments delivered${totalText ? ` (video shows ${totalText})` : ""}.`);
  }

  const queue = [...jobs];
  let failed = 0;
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = client();
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (done()) break;
        try {
          await one(c, job);
        } catch (err) {
          failed++;
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${job.videoId}: ${msg}`);
          videos.push({ videoId: job.videoId, error: msg });
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    comments: delivered,
    videosFound: jobs.length,
    failedVideos: failed,
    stoppedBecause,
    sources,
    videos,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} comments delivered from ${jobs.length} videos (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (jobs.length && failed === jobs.length) throw new Error("YouTube didn't answer for any of the videos. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} comments delivered.`
      : delivered > 0 ? `${delivered} comments delivered. ${REVIEW_ASK}`
      : jobs.length ? "No comments found: comments may be off, or none matched your keywords."
      : "No videos found. Check the links or search terms.",
  );
}
