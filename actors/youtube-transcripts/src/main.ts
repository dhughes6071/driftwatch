/**
 * Apify Actor entry point -- "YouTube Transcript Scraper".
 *
 * One row per video: the transcript (plain text, plus timed segments, SRT,
 * VTT or timestamped text on request) with the video's details. Takes video,
 * Shorts, channel, playlist and @handle links, or search terms.
 *
 * MONETIZATION: pay-per-event, `transcript` per video whose transcript was
 * delivered. Videos without captions come back as free rows (or are skipped).
 */
import { Actor, log } from "apify";
import { Blocked, YouTubeClient } from "./client.ts";
import {
  captionTracks, channelInfo, listVideos, parseJson3, parseTarget, pickTrack, plainText, timestampedText, toSrt, toVtt, trackUrl, videoDetails,
  type ListedVideo, type Target, type TranscriptType,
} from "./parse.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["videoId", "language"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/youtube-transcript-scraper";
const EVENT = "transcript";
const WORKERS = 6;

/** Channel tab filters, as YouTube's own app sends them. */
const CHANNEL_TABS: Record<string, string> = {
  videos: "EgZ2aWRlb3PyBgQKAjoA",
  shorts: "EgZzaG9ydHPyBgUKA5oBAA==",
  streams: "EgdzdHJlYW1z8gYECgJ6AA==",
};
/** Search filter: videos only. */
const SEARCH_VIDEOS = "EgIQAQ==";

type Format = "segments" | "srt" | "vtt" | "timestampedText";

interface Input {
  urls?: (string | { url?: string })[];
  searchQueries?: string[];
  maxVideosPerSource?: number;
  channelContent?: "videos" | "shorts" | "streams" | "all";
  languages?: string[];
  fallbackToAnyLanguage?: boolean;
  transcriptType?: TranscriptType;
  outputFormats?: Format[];
  includeVideosWithoutTranscript?: boolean;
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
  const perSource = Math.max(1, Math.min(5000, Math.floor(input.maxVideosPerSource ?? 20)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 1000));
  const languages = (input.languages ?? ["en"]).map((l) => l.trim()).filter(Boolean);
  const fallback = input.fallbackToAnyLanguage ?? true;
  const type: TranscriptType = input.transcriptType && ["any", "manual", "auto"].includes(input.transcriptType) ? input.transcriptType : "any";
  const formats = new Set<Format>(input.outputFormats ?? ["segments"]);
  const keepEmpty = input.includeVideosWithoutTranscript ?? true;
  const tabs = input.channelContent === "all" ? ["videos", "shorts", "streams"] : [input.channelContent && CHANNEL_TABS[input.channelContent] ? input.channelContent : "videos"];

  const proxy = await Actor.createProxyConfiguration(
    (input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" },
  );
  const newClient = () => new YouTubeClient({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
  const clients: YouTubeClient[] = [];
  const client = () => {
    const c = newClient();
    clients.push(c);
    return c;
  };

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let free = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Charges and pushes one transcript row, within maxResults and the run's cost limit. */
  async function pushPaid(row: Record<string, unknown>): Promise<boolean> {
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
  const add = (videoId: string, source: string, listed?: ListedVideo) => {
    if (queued.has(videoId)) return;
    queued.add(videoId);
    jobs.push({ videoId, source, listed });
  };
  const summary: Record<string, unknown>[] = [];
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
        summary.push({ source: t.input, type: "playlist", videos: n });
        log.info(`Playlist ${t.id}: ${n} videos.`);
        continue;
      }
      const channelId = t.kind === "channel" ? t.id : await lister.resolveChannel(t.url);
      if (!channelId) {
        log.warning(`Couldn't find the channel for ${t.input}; skipped.`);
        summary.push({ source: t.input, type: "channel", error: "channel not found" });
        continue;
      }
      let total = 0;
      for (const tab of tabs) {
        let name: string | undefined;
        const n = await collect(
          t.input,
          async () => {
            const a = await lister.browse({ browseId: channelId, params: CHANNEL_TABS[tab] });
            name = channelInfo(a).channelName;
            return a;
          },
          (c) => lister.browse({ continuation: c }),
        );
        total += n;
        log.info(`Channel ${name ?? channelId} (${tab}): ${n} videos.`);
      }
      summary.push({ source: t.input, type: "channel", channelId, videos: total });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Skipped ${t.input}: ${msg}`);
      summary.push({ source: t.input, error: msg });
    }
  }
  for (const q of queries) {
    if (done()) break;
    try {
      const n = await collect(`search: ${q}`, () => lister.search({ query: q, params: SEARCH_VIDEOS }), (c) => lister.search({ continuation: c }));
      summary.push({ source: `search: ${q}`, type: "search", videos: n });
      log.info(`Search "${q}": ${n} videos.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Search "${q}" failed: ${msg}`);
      summary.push({ source: `search: ${q}`, error: msg });
    }
  }
  log.info(`${jobs.length} videos to fetch.`);

  // 2. Transcripts.
  let noTranscript = 0, unavailable = 0, failed = 0;
  async function one(c: YouTubeClient, job: Job) {
    const url = `https://www.youtube.com/watch?v=${job.videoId}`;
    const base: Record<string, unknown> = { videoId: job.videoId, url, source: job.source };
    const player = await c.player(job.videoId);
    const ps = player?.playabilityStatus;
    const d = videoDetails(player, job.videoId);
    Object.assign(base, {
      title: d.title ?? job.listed?.title ?? null,
      channelName: d.channelName,
      channelId: d.channelId,
      channelUrl: d.channelId ? `https://www.youtube.com/channel/${d.channelId}` : null,
      durationSeconds: d.durationSeconds,
      viewCount: d.viewCount,
      publishedTimeText: job.listed?.publishedTimeText ?? null,
      isShort: job.listed?.isShort ?? job.source.includes("/shorts/"),
      description: d.description,
      keywords: d.keywords,
      thumbnailUrl: d.thumbnailUrl,
    });
    const empty = async (reason: string) => {
      if (keepEmpty) {
        free++;
        await Actor.pushData({ ...base, transcriptAvailable: false, error: reason, scrapedAt: new Date().toISOString() });
      }
    };
    if (ps?.status && ps.status !== "OK") {
      unavailable++;
      return empty(`Video unavailable: ${ps.reason ?? ps.status}`);
    }
    const tracks = captionTracks(player);
    const available = tracks.map((t) => ({ language: t.languageCode, name: t.languageName, isAutoGenerated: t.isAutoGenerated }));
    base.availableLanguages = available;
    const track = pickTrack(tracks, languages, type, fallback);
    if (!track) {
      noTranscript++;
      return empty(tracks.length ? `No ${type === "any" ? "" : type === "manual" ? "human-made " : "auto-generated "}transcript in ${languages.join(", ") || "any language"}` : "This video has no captions");
    }
    const body = await c.timedtext(trackUrl(track));
    const segs = body ? parseJson3(body) : [];
    if (!segs.length) {
      noTranscript++;
      return empty("YouTube returned an empty transcript");
    }
    const text = plainText(segs);
    const row: Record<string, unknown> = {
      ...base,
      transcriptAvailable: true,
      language: track.languageCode,
      languageName: track.languageName,
      isAutoGenerated: track.isAutoGenerated,
      text,
      wordCount: text.split(/\s+/).filter(Boolean).length,
      ...(formats.has("segments") ? { segments: segs } : {}),
      ...(formats.has("timestampedText") ? { timestampedText: timestampedText(segs) } : {}),
      ...(formats.has("srt") ? { srt: toSrt(segs) } : {}),
      ...(formats.has("vtt") ? { vtt: toVtt(segs) } : {}),
      scrapedAt: new Date().toISOString(),
    };
    await pushPaid(row);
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
          log.warning(`Skipped ${job.videoId}: ${msg}`);
          if (!(err instanceof Blocked)) c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    transcripts: delivered,
    videosWithoutTranscript: noTranscript,
    unavailableVideos: unavailable,
    failedVideos: failed,
    freeRows: free,
    videosFound: jobs.length,
    stoppedBecause,
    sources: summary,
    requests: clients.reduce((n, c) => n + c.requests, 0),
    ipSwitches: clients.reduce((n, c) => n + c.rotations, 0),
    proxyKB: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1024),
    finishedAt: new Date().toISOString(),
  });
  log.info(`Done. ${delivered} transcripts delivered; ${noTranscript} videos without a transcript, ${unavailable} unavailable, ${failed} failed (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (jobs.length && failed === jobs.length) throw new Error("YouTube didn't answer for any of the videos. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} transcripts delivered.`
      : delivered > 0 ? `${delivered} transcripts delivered. ${REVIEW_ASK}`
      : jobs.length ? "No transcripts found for these videos. Try other languages, or turn on 'Any language'."
      : "No videos found. Check the links or search terms.",
  );
}
