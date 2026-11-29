/**
 * Apify Actor entry point -- "Truth Social Scraper".
 *
 * Posts ("truths") and profiles from Truth Social accounts: text, date,
 * likes, retruths, replies, up/down votes, media, links, hashtags, mentions,
 * retruths and quotes, plus each account's followers, bio and post count.
 * Uses Truth Social's public API through US residential IPs (it turns away
 * datacenter IPs); bot checks are never solved, only retried elsewhere.
 *
 * MONETIZATION: pay-per-event.
 *   post     -- one post
 *   profile  -- one profile row
 */
import { Actor, log } from "apify";
import { Blocked, Client } from "./client.ts";
import { handleOf, isBlocked, toPost, toProfile, urls } from "./truth.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["dataType", "postId", "profileId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/truth-social-scraper";
const EV_POST = "post";
const EV_PROFILE = "profile";

interface Input {
  profiles?: string[];
  maxPostsPerProfile?: number;
  postedAfter?: string;
  includeReplies?: boolean;
  includeRetruths?: boolean;
  onlyWithMedia?: boolean;
  includeProfiles?: boolean;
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
  const handles = [...new Set((input.profiles ?? []).map((p) => handleOf(p)).filter((h): h is string => !!h))];
  for (const p of input.profiles ?? []) if (p.trim() && !handleOf(p)) log.warning(`Not a Truth Social profile, skipped: ${p}`);
  if (!handles.length) throw new Error("Add Truth Social profiles, e.g. realDonaldTrump or https://truthsocial.com/@realDonaldTrump.");

  const perProfile = Math.max(1, Math.min(100_000, Math.floor(input.maxPostsPerProfile ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const after = input.postedAfter && !Number.isNaN(Date.parse(input.postedAfter)) ? Date.parse(input.postedAfter) : 0;
  const withReplies = input.includeReplies ?? false;
  const withRetruths = input.includeRetruths ?? true;
  const withProfiles = input.includeProfiles ?? true;

  const custom = input.proxyConfiguration as { useApifyProxy?: boolean; apifyProxyGroups?: string[]; proxyUrls?: string[] } | undefined;
  const ownProxies = custom && (custom.useApifyProxy === false || custom.proxyUrls?.length || custom.apifyProxyGroups?.length);
  const proxy = await Actor.createProxyConfiguration(ownProxies ? (custom as any) : { groups: ["RESIDENTIAL"], countryCode: "US" });
  const clients: Client[] = [];
  const pool: Client[] = [];
  const take = () => pool.pop() ?? (() => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, maxAttempts: 8, timeoutMs: 30_000, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  })();
  async function json<T = any>(url: string): Promise<T | null> {
    const c = take();
    try {
      return await c.fetch(url, { headers: { accept: "application/json" } }, (status, body) => {
        if (status === 404) return { gone: "not found" };
        if (isBlocked(status, body)) return { retry: "bot check" };
        if (status === 401) return { gone: "needs login" };
        try {
          return { ok: JSON.parse(body) as T };
        } catch {
          return { retry: "not JSON" };
        }
      });
    } finally {
      pool.push(c);
    }
  }

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failures = 0;
  const reserved: Record<string, number> = { [EV_POST]: 0, [EV_PROFILE]: 0 };
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function deliver(rows: Record<string, unknown>[], event: string) {
    if (!rows.length || done()) return 0;
    let k = Math.min(rows.length, maxResults - delivered);
    if (isPpe) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event) - reserved[event];
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (!k) return 0;
    delivered += k;
    reserved[event] += k;
    const now = new Date().toISOString();
    const res = await Actor.pushData(rows.slice(0, k).map((r) => ({ ...r, scrapedAt: now })), event);
    reserved[event] -= k;
    if (res?.eventChargeLimitReached) budgetReached = true;
    return k;
  }

  // Progress survives Apify moving the run to another server (it restarts the Actor):
  // finished profiles are skipped and an unfinished one resumes after its last delivered post.
  type Progress = { done: boolean; n: number; maxId?: string; pages: number; profileSent: boolean };
  const state = ((await Actor.getValue<{ delivered: number; profiles: Record<string, Progress>; summary: Record<string, unknown>[] }>("STATE")) ?? { delivered: 0, profiles: {}, summary: [] });
  delivered = state.delivered;
  const save = () => Actor.setValue("STATE", { ...state, delivered });
  Actor.on("migrating", save);
  Actor.on("persistState", save);
  const summary = state.summary;
  async function oneProfile(handle: string) {
    const prog = (state.profiles[handle] ??= { done: false, n: 0, pages: 0, profileSent: false });
    if (prog.done) return;
    let acct: any;
    try {
      acct = await json(urls.lookup(handle));
    } catch (err) {
      failures++;
      log.warning(`@${handle}: ${err instanceof Blocked ? "Truth Social kept refusing; try again later" : err instanceof Error ? err.message : err}`);
      return;
    }
    if (!acct?.id) {
      log.warning(`@${handle}: no such Truth Social account.`);
      summary.push({ profile: handle, posts: 0, error: "not found" });
      return;
    }
    const profile = toProfile(acct);
    if (withProfiles && !prog.profileSent) {
      await deliver([{ dataType: "profile", ...profile }], EV_PROFILE);
      prog.profileSent = true;
    }
    let n = prog.n, maxId = prog.maxId, pages = prog.pages;
    while (n < perProfile && !done()) {
      let list: any[] | null;
      try {
        list = await json<any[]>(urls.statuses(acct.id, { maxId, excludeReplies: !withReplies, onlyMedia: input.onlyWithMedia }));
      } catch (err) {
        failures++;
        log.warning(`@${handle} posts: ${err instanceof Error ? err.message : err}`);
        break;
      }
      if (!Array.isArray(list) || !list.length) break;
      pages++;
      const pageEnd = list[list.length - 1].id;
      let posts = list.map(toPost);
      // Pinned posts come first whatever their date; the date cut-off only ends paging on unpinned ones.
      const old = after ? posts.findIndex((p) => !p.pinned && p.createdAt && Date.parse(p.createdAt) < after) : -1;
      if (old >= 0) posts = posts.slice(0, old);
      if (after) posts = posts.filter((p) => !p.createdAt || Date.parse(p.createdAt) >= after);
      if (!withRetruths) posts = posts.filter((p) => !p.isRetruth);
      const want = posts.slice(0, perProfile - n);
      const k = await deliver(want.map((p) => ({ dataType: "post", ...p, followers: profile.followers })), EV_POST);
      n += k;
      // Resume point: after the last delivered post (or the whole page when all of it went out or was filtered away).
      maxId = k < want.length ? (want[k - 1]?.postId ?? maxId) : pageEnd;
      Object.assign(prog, { n, maxId, pages });
      if (old >= 0) break;
    }
    prog.done = !done() || n >= perProfile;
    summary.push({ profile: handle, posts: n, pages, followers: profile.followers });
    log.info(`@${handle}: ${n} posts from ${pages} pages.`);
    await Actor.setStatusMessage(`${delivered} rows so far.`);
  }

  const queue = [...handles];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      for (let h = queue.shift(); h && !done(); h = queue.shift()) await oneProfile(h);
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", { rows: delivered, failures, profiles: summary, requests, ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), megabytes: Math.round(clients.reduce((n, c) => n + c.bytes, 0) / 1e5) / 10, stoppedBecause, finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} rows (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && failures) throw new Error("Nothing could be collected from Truth Social. Try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} rows. ${REVIEW_ASK}` : "No posts found.");
}
