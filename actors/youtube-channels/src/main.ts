/**
 * Apify Actor entry point -- "YouTube Channel Scraper".
 *
 * One row per channel: name, @handle, subscribers, exact total views, video
 * count, join date, country, description, external links, emails written in
 * the public description (and whether a hidden business email exists), avatar,
 * banner and verified badge, plus optional stats from its latest videos.
 * From channel links, @handles or ids, or channel searches.
 *
 * Shares src/client.ts and src/parse.ts with actors/youtube-transcripts
 * (kept identical by test/sync.test.ts).
 *
 * MONETIZATION: pay-per-event, `channel` per row delivered.
 */
import { Actor, log } from "apify";
import { Blocked, YouTubeClient } from "./client.ts";
import { listVideos, parseTarget } from "./parse.ts";
import { emailsIn, parseAbout, parseChannelSearch, parseCount, parseHeader } from "./channels.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["channelId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/youtube-channel-scraper";
const EVENT = "channel";
const WORKERS = 6;
const SEARCH_CHANNELS = "EgIQAg==";
const VIDEOS_TAB = "EgZ2aWRlb3PyBgQKAjoA";

interface Input {
  channels?: (string | { url?: string })[];
  searchQueries?: string[];
  maxChannelsPerSearch?: number;
  includeRecentVideos?: boolean;
  minSubscribers?: number;
  maxSubscribers?: number;
  onlyWithEmail?: boolean;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

interface Job {
  channelId?: string;
  url?: string;
  source: string;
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
  const raw = (input.channels ?? []).map((c) => (typeof c === "string" ? c : c?.url ?? "")).map((s) => s.trim()).filter(Boolean);
  const queries = (input.searchQueries ?? []).map((q) => q.trim()).filter(Boolean);
  if (!raw.length && !queries.length) throw new Error("Add channel links, @handles or channel ids, or a search term.");
  const perSearch = Math.max(1, Math.min(1000, Math.floor(input.maxChannelsPerSearch ?? 50)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 1000));
  const withVideos = input.includeRecentVideos ?? false;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: YouTubeClient[] = [];
  const client = () => {
    const c = new YouTubeClient({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, filtered = 0, failed = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function push(row: Record<string, unknown>) {
    if (delivered >= maxResults) return;
    if (isPpe && Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) < 1) {
      budgetReached = true;
      return;
    }
    // Reserve before awaiting: workers push at the same moment.
    delivered++;
    const res = await Actor.pushData(row, EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  // 1. Jobs from links and from channel searches.
  const jobs: Job[] = [];
  const queued = new Set<string>();
  for (const r of raw) {
    const t = parseTarget(r);
    if (t?.kind === "channel") {
      if (!queued.has(t.id)) jobs.push({ channelId: t.id, source: r }), queued.add(t.id);
    } else if (t?.kind === "handle") jobs.push({ url: t.url, source: r });
    else log.warning(`Not a YouTube channel link, @handle or channel id, skipped: ${r}`);
  }
  const lister = client();
  const summary: Record<string, unknown>[] = [];
  for (const q of queries) {
    if (done()) break;
    try {
      let answer = await lister.search({ query: q, params: SEARCH_CHANNELS });
      let n = 0;
      for (let page = 0; page < 60 && n < perSearch; page++) {
        const { channels, next } = parseChannelSearch(answer);
        for (const ch of channels) {
          if (n >= perSearch) break;
          if (queued.has(ch.channelId)) continue;
          queued.add(ch.channelId);
          jobs.push({ channelId: ch.channelId, source: `search: ${q}` });
          n++;
        }
        if (!next || !channels.length || n >= perSearch) break;
        answer = await lister.search({ continuation: next });
      }
      summary.push({ source: `search: ${q}`, channels: n });
      log.info(`Search "${q}": ${n} channels.`);
    } catch (err) {
      summary.push({ source: `search: ${q}`, error: err instanceof Error ? err.message : String(err) });
    }
  }
  log.info(`${jobs.length} channels to read.`);

  // 2. Details.
  async function one(c: YouTubeClient, job: Job) {
    const id = job.channelId ?? (await c.resolveChannel(job.url!));
    if (!id) {
      log.warning(`Channel not found: ${job.source}`);
      summary.push({ source: job.source, error: "channel not found" });
      return;
    }
    if (job.url) {
      if (queued.has(id)) return;
      queued.add(id);
    }
    const home = await c.browse({ browseId: id });
    const h = parseHeader(home);
    const about = h.aboutToken ? parseAbout(await c.browse({ continuation: h.aboutToken })) : null;
    const subs = about?.subscribers ?? null;
    const emails = emailsIn(about?.description);
    if ((input.minSubscribers != null && (subs ?? 0) < input.minSubscribers) || (input.maxSubscribers != null && subs != null && subs > input.maxSubscribers) || (input.onlyWithEmail && !emails.length)) {
      filtered++;
      return;
    }
    let recent: Record<string, unknown> = {};
    if (withVideos) {
      const vids = listVideos(await c.browse({ browseId: id, params: VIDEOS_TAB })).videos.slice(0, 10);
      const views = vids.map((v) => parseCount(v.viewCountText)).filter((v): v is number => v != null);
      recent = {
        latestVideoTitle: vids[0]?.title ?? null,
        latestVideoUrl: vids[0] ? `https://www.youtube.com/watch?v=${vids[0].videoId}` : null,
        latestVideoPublished: vids[0]?.publishedTimeText ?? null,
        recentVideosAvgViews: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null,
        recentVideosCounted: views.length,
      };
    }
    await push({
      channelId: h.channelId ?? id,
      name: h.name,
      handle: h.handle,
      url: about?.channelUrl ?? (h.handle ? `https://www.youtube.com/${h.handle}` : `https://www.youtube.com/channel/${id}`),
      subscribers: subs,
      subscribersText: about?.subscribersText ?? null,
      totalViews: about?.totalViews ?? null,
      videoCount: about?.videoCount ?? null,
      joinedDate: about?.joinedDate ?? null,
      country: about?.country ?? null,
      description: about?.description ?? null,
      emails,
      hasHiddenBusinessEmail: about?.hasHiddenBusinessEmail ?? false,
      links: about?.links ?? [],
      verified: h.verified,
      keywords: h.keywords,
      isFamilySafe: h.isFamilySafe,
      avatarUrl: h.avatarUrl,
      bannerUrl: h.bannerUrl,
      ...recent,
      source: job.source,
      scrapedAt: new Date().toISOString(),
    });
  }

  const queue = [...jobs];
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
          log.warning(`Skipped ${job.source}: ${msg}`);
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    channels: delivered,
    filteredOut: filtered,
    failed,
    stoppedBecause,
    sources: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} channels delivered, ${filtered} left out by your filters, ${failed} failed (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (jobs.length && failed === jobs.length) throw new Error("YouTube didn't answer for any of the channels. Please try again in a few minutes.");
  await Actor.exit(delivered > 0 ? `${delivered} channels delivered. ${REVIEW_ASK}` : "No channels matched. Check the links or loosen the filters.");
}
