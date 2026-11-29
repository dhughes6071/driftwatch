/**
 * Apify Actor entry point -- "Telegram Channel Scraper".
 *
 * Posts from public Telegram channels (text, date, views, reactions, links,
 * hashtags, photos, videos, link previews, forwards and replies), newest
 * first, optionally only posts matching a search or published after a date.
 * Plus one row per channel (title, description, subscribers, media counts).
 * Reads Telegram's own public web preview (t.me/s/...), no login.
 *
 * MONETIZATION: pay-per-event, `post` per post row, `channel` per channel row.
 */
import { Actor, log } from "apify";
import { Client } from "./client.ts";
import { channelName, pageUrl, parseChannel, parsePosts } from "./telegram.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["type", "postId", "channel"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/telegram-channel-scraper";
const WORKERS = 4;

interface Input {
  channels?: string[];
  maxPostsPerChannel?: number;
  searchInChannel?: string;
  postsAfter?: string;
  includeChannelInfo?: boolean;
  onlyChannelInfo?: boolean;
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
  const names: string[] = [];
  for (const c of input.channels ?? []) {
    const n = channelName(c);
    if (n && !names.includes(n.toLowerCase())) names.push(n.toLowerCase());
    else if (!n && c.trim()) log.warning(`Not a public Telegram channel link or @username, skipped: ${c}`);
  }
  if (!names.length) throw new Error("Add at least one public Telegram channel (t.me/name or @name).");
  const perChannel = Math.max(1, Math.min(100_000, Math.floor(input.maxPostsPerChannel ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const q = input.searchInChannel?.trim() || undefined;
  const after = input.postsAfter ? new Date(input.postsAfter) : null;
  if (after && Number.isNaN(after.getTime())) throw new Error(`"Posts after" must be a date like 2026-01-31.`);
  const infoOnly = input.onlyChannelInfo ?? false;
  const withInfo = infoOnly || (input.includeChannelInfo ?? false);

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const get = (c: Client, url: string) =>
    c.fetch(url, {}, (s, b, l) => {
      if (s === 200) return b.includes("tgme_") ? { ok: b } : { retry: "not a Telegram page" };
      // A private or missing channel redirects to the plain t.me page.
      if (s >= 300 && s < 400) return { gone: `redirect ${l ?? ""}` };
      if (s === 404) return { gone: "404" };
      return { retry: `HTTP ${s}` };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function push(rows: Record<string, unknown>[], event: "post" | "channel"): Promise<number> {
    let n = Math.min(rows.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    // Reserve before awaiting: workers push at the same moment.
    delivered += n;
    const res = await Actor.pushData(rows.slice(0, n), event);
    if (res?.eventChargeLimitReached) budgetReached = true;
    return n;
  }

  const summary: Record<string, unknown>[] = [];
  async function one(c: Client, name: string) {
    const first = await get(c, pageUrl(name, undefined, q));
    if (!first) {
      log.warning(`@${name} isn't a public channel (or doesn't exist); skipped.`);
      summary.push({ channel: name, error: "not a public channel" });
      return;
    }
    const ch = parseChannel(first, name);
    if (!ch) {
      log.warning(`@${name} has no public preview (it may be a group or a private channel); skipped.`);
      summary.push({ channel: name, error: "no public preview" });
      return;
    }
    if (withInfo) await push([{ type: "channel", ...ch, scrapedAt: new Date().toISOString() }], "channel");
    if (infoOnly) {
      summary.push({ channel: name, subscribers: ch.subscribers, posts: 0 });
      log.info(`@${ch.username}: ${ch.subscribers ?? "?"} subscribers.`);
      return;
    }
    let got = 0, page = first, pages = 0;
    const seen = new Set<number>();
    while (got < perChannel && !done() && pages < 10_000) {
      pages++;
      // Pages list oldest first; deliver newest first.
      const posts = parsePosts(page).filter((p) => !seen.has(p.postId)).sort((a, b) => b.postId - a.postId);
      if (!posts.length) break;
      for (const p of posts) seen.add(p.postId);
      let tooOld = false;
      const fresh = posts.filter((p) => {
        if (after && p.date && new Date(p.date) < after) {
          tooOld = true;
          return false;
        }
        return true;
      });
      const rows = fresh.slice(0, perChannel - got).map((p) => ({ type: "post", ...p, channelTitle: ch.title, channelSubscribers: ch.subscribers, ...(q ? { searchTerm: q } : {}), scrapedAt: new Date().toISOString() }));
      got += await push(rows, "post");
      const lowest = Math.min(...posts.map((p) => p.postId));
      if (tooOld || lowest <= 1) break;
      const next = await get(c, pageUrl(name, lowest, q));
      if (!next) break;
      page = next;
    }
    summary.push({ channel: name, subscribers: ch.subscribers, posts: got, pages });
    log.info(`@${ch.username} (${ch.subscribers ?? "?"} subscribers): ${got} posts.`);
  }

  const queue = [...names];
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
      clients.push(c);
      for (let n = queue.shift(); n; n = queue.shift()) {
        if (done()) break;
        try {
          await one(c, n);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped @${n}: ${msg}`);
          summary.push({ channel: n, error: msg });
          c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { rows: delivered, stoppedBecause, channels: summary, requests: clients.reduce((n, c) => n + c.requests, 0), ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} rows delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("None of the channels could be read. Check that they are public channels.");
  await Actor.exit(delivered > 0 ? `${delivered} rows delivered. ${REVIEW_ASK}` : "Nothing found. Check the channel names, search words or date.");
}
