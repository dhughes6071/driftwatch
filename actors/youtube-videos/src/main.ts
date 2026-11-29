/**
 * Apify Actor entry point -- "YouTube Scraper" (videos and channels).
 *
 * One row per video: title, upload date, exact views and likes, comment
 * count, duration, tags, hashtags, description, thumbnail, and the channel's
 * name, handle, subscribers and verified badge. Takes video, Shorts, channel,
 * playlist and @handle links, or search terms with YouTube's search filters.
 *
 * Shares src/client.ts and src/parse.ts with actors/youtube-transcripts
 * (kept identical by test/sync.test.ts).
 *
 * MONETIZATION: pay-per-event, `video` per row delivered.
 */
import { Actor, log } from "apify";
import { Blocked, YouTubeClient } from "./client.ts";
import { channelInfo, listVideos, parseTarget, videoDetails, type ListedVideo, type Target } from "./parse.ts";
import { approxAgeDays, formatDuration, hashtags, parseWatch, searchParams, type Length, type SearchSort, type UploadDate } from "./videos.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["videoId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/youtube-video-scraper";
const EVENT = "video";
const WORKERS = 8;
const CHANNEL_TABS: Record<string, string> = {
  videos: "EgZ2aWRlb3PyBgQKAjoA",
  shorts: "EgZzaG9ydHPyBgUKA5oBAA==",
  streams: "EgdzdHJlYW1z8gYECgJ6AA==",
};

interface Input {
  urls?: (string | { url?: string })[];
  searchQueries?: string[];
  maxVideosPerSource?: number;
  channelContent?: "videos" | "shorts" | "streams" | "all";
  searchSort?: SearchSort;
  uploadDate?: UploadDate;
  videoLength?: Length;
  publishedAfter?: string;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

interface Job {
  videoId: string;
  source: string;
  listed?: ListedVideo;
  fromChannel?: boolean;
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
  const perSource = Math.max(1, Math.min(5000, Math.floor(input.maxVideosPerSource ?? 50)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 1000));
  const tabs = input.channelContent === "all" ? ["videos", "shorts", "streams"] : [input.channelContent && CHANNEL_TABS[input.channelContent] ? input.channelContent : "videos"];
  const after = input.publishedAfter ? new Date(input.publishedAfter) : null;
  if (after && Number.isNaN(after.getTime())) throw new Error(`"Published after" must be a date like 2026-01-31.`);
  const afterDay = after ? after.toISOString().slice(0, 10) : null;
  const maxAgeDays = after ? (Date.now() - after.getTime()) / 86_400_000 : null;
  const sp = searchParams(input.searchSort ?? "relevance", input.uploadDate ?? "any", input.videoLength ?? "any");

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  // The app-player call sometimes gets "confirm you're not a bot" on datacenter IPs but almost never on residential
  // ones. It tries two datacenter IPs first and falls back to US residential (about 60 KB, billed per GB).
  const residential = Actor.isAtHome() || process.env.APIFY_PROXY_PASSWORD || process.env.APIFY_TOKEN
    ? await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" })
    : undefined;
  const clients: YouTubeClient[] = [];
  const client = (p = proxy, maxAttempts = 6) => {
    const c = new YouTubeClient({ proxyUrl: p ? (sid) => p.newUrl(sid) : undefined, maxAttempts, log: (m) => log.debug(m) });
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

  async function push(row: Record<string, unknown>): Promise<boolean> {
    if (delivered >= maxResults) return false;
    if (isPpe && Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) < 1) {
      budgetReached = true;
      return false;
    }
    // Reserve before awaiting: workers push at the same moment.
    delivered++;
    const res = await Actor.pushData(row, EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return true;
  }

  // 1. Expand channels, playlists and searches into videos.
  const jobs: Job[] = [];
  const queued = new Set<string>();
  const add = (videoId: string, source: string, listed?: ListedVideo, fromChannel = false) => {
    if (queued.has(videoId)) return;
    queued.add(videoId);
    jobs.push({ videoId, source, listed, fromChannel });
  };
  const sources: Record<string, unknown>[] = [];
  const lister = client();
  async function collect(source: string, first: () => Promise<any>, next: (token: string) => Promise<any>, fromChannel = false) {
    let answer = await first();
    let n = 0;
    for (let page = 0; page < 300 && n < perSource && !outOfTime(); page++) {
      const { videos, next: token } = listVideos(answer);
      let tooOld = false;
      for (const v of videos) {
        if (n >= perSource) break;
        // Channels list newest first: stop once clearly older than "published after" (a month of slack for "1 month ago").
        const age = approxAgeDays(v.publishedTimeText);
        if (fromChannel && maxAgeDays != null && age != null && age > maxAgeDays + 31) {
          tooOld = true;
          break;
        }
        if (!queued.has(v.videoId)) n++;
        add(v.videoId, source, v, fromChannel);
      }
      if (tooOld || !token || n >= perSource) break;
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
        log.info(`Playlist ${t.id}: ${n} videos.`);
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
        const n = await collect(t.input, async () => {
          const a = await lister.browse({ browseId: channelId, params: CHANNEL_TABS[tab] });
          name = channelInfo(a).channelName;
          return a;
        }, (c) => lister.browse({ continuation: c }), true);
        total += n;
        log.info(`Channel ${name ?? channelId} (${tab}): ${n} videos.`);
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
      const n = await collect(`search: ${q}`, () => lister.search({ query: q, params: sp }), (c) => lister.search({ continuation: c }));
      sources.push({ source: `search: ${q}`, type: "search", videos: n });
      log.info(`Search "${q}": ${n} videos.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Search "${q}" failed: ${msg}`);
      sources.push({ source: `search: ${q}`, error: msg });
    }
  }
  log.info(`${jobs.length} videos to read.`);

  // 2. Details.
  let unavailable = 0, older = 0, failed = 0;
  let residentialFallbacks = 0;
  /** The player call tries two datacenter IPs first, then residential (bigger cost, rarely refused). */
  async function playerOf(pd: YouTubeClient, pr: YouTubeClient, id: string) {
    try {
      return await pd.player(id);
    } catch (err) {
      if (!(err instanceof Blocked) || !residential) throw err;
      residentialFallbacks++;
      return pr.player(id);
    }
  }

  async function one(c: YouTubeClient, pd: YouTubeClient, pr: YouTubeClient, job: Job) {
    const [player, next] = await Promise.all([playerOf(pd, pr, job.videoId), c.next({ videoId: job.videoId })]);
    const ps = player?.playabilityStatus;
    const d = videoDetails(player, job.videoId);
    const w = parseWatch(next);
    if ((!ps || ps.status !== "OK") && !w?.title) {
      unavailable++;
      log.info(`${job.videoId}: unavailable (${ps?.reason ?? ps?.status ?? "no data"}); skipped, not charged.`);
      return;
    }
    if (afterDay && w?.publishedDate && w.publishedDate < afterDay) {
      older++;
      return;
    }
    const description = d.description ?? w?.description ?? null;
    const isShort = job.listed?.isShort ?? (job.source.includes("/shorts/") || (d.durationSeconds != null && d.durationSeconds <= 180 && /#shorts/i.test(description ?? "")));
    await push({
      videoId: job.videoId,
      url: isShort ? `https://www.youtube.com/shorts/${job.videoId}` : `https://www.youtube.com/watch?v=${job.videoId}`,
      title: w?.title ?? d.title ?? job.listed?.title ?? null,
      publishedDate: w?.publishedDate ?? null,
      publishedTimeText: job.listed?.publishedTimeText ?? null,
      viewCount: d.viewCount ?? w?.viewCount ?? null,
      likeCount: w?.likeCount ?? null,
      commentCount: w?.commentCount ?? null,
      commentCountText: w?.commentCountText ?? null,
      durationSeconds: d.durationSeconds,
      duration: formatDuration(d.durationSeconds),
      isShort,
      isLive: d.isLive || !!w?.isLive,
      channelName: w?.channelName ?? d.channelName,
      channelId: d.channelId ?? w?.channelId ?? null,
      channelHandle: w?.channelHandle ?? null,
      channelUrl: (d.channelId ?? w?.channelId) ? `https://www.youtube.com/channel/${d.channelId ?? w?.channelId}` : null,
      channelSubscribers: w?.channelSubscribers ?? null,
      channelSubscribersText: w?.channelSubscribersText ?? null,
      channelVerified: w?.channelVerified ?? false,
      description,
      hashtags: hashtags(description),
      tags: d.keywords,
      thumbnailUrl: `https://i.ytimg.com/vi/${job.videoId}/hqdefault.jpg`,
      source: job.source,
      scrapedAt: new Date().toISOString(),
    });
  }

  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = client();
      const pd = client(proxy, 2);
      const pr = client(residential ?? proxy);
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (done()) break;
        try {
          await one(c, pd, pr, job);
        } catch (err) {
          failed++;
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${job.videoId}: ${msg}`);
          if (!(err instanceof Blocked)) {
            c.rotate();
            pd.rotate();
          }
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    videos: delivered,
    videosFound: jobs.length,
    unavailableVideos: unavailable,
    olderThanPublishedAfter: older,
    failedVideos: failed,
    residentialFallbacks,
    stoppedBecause,
    sources,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} videos delivered; ${unavailable} unavailable, ${older} older than your date, ${failed} failed (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (jobs.length && failed === jobs.length) throw new Error("YouTube didn't answer for any of the videos. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} videos delivered.`
      : delivered > 0 ? `${delivered} videos delivered. ${REVIEW_ASK}`
      : "No videos found. Check the links, search terms or date filter.",
  );
}
