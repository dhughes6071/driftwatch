/**
 * Apify Actor entry point -- "Pinterest Scraper".
 *
 * Pins from searches, boards and profiles (title, description, outbound link
 * and domain, product name, image, created date, reactions, pinner and board),
 * plus one row per profile (followers, monthly views, pin and board counts,
 * website). Uses the public calls pinterest.com makes for logged-out visitors.
 *
 * MONETIZATION: pay-per-event, `pin` per pin row, `profile` per profile row.
 */
import { Actor, log } from "apify";
import { Client } from "./client.ts";
import { HANDLERS, parseBoardId, parsePinList, parseProfile, parseTarget, resourceUrl, type Pin, type Target } from "./pinterest.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["type", "pinId", "username"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/pinterest-scraper";
const WORKERS = 4;

interface Input {
  searchQueries?: string[];
  urls?: string[];
  maxPinsPerSource?: number;
  includeProfilePins?: boolean;
  skipPromoted?: boolean;
  onlyWithLink?: boolean;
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
  const queries = (input.searchQueries ?? []).map((q) => q.trim()).filter(Boolean);
  const targets: Target[] = [];
  for (const u of input.urls ?? []) {
    const t = parseTarget(u);
    if (t) targets.push(t);
    else if (u.trim()) log.warning(`Not a Pinterest profile or board link, skipped: ${u}`);
  }
  if (!queries.length && !targets.length) throw new Error("Add a search term, or Pinterest profile or board links.");
  const perSource = Math.max(1, Math.min(5000, Math.floor(input.maxPinsPerSource ?? 100)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 5000));
  const profilePins = input.includeProfilePins ?? false;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: Client[] = [];
  const newClient = () => {
    const c = new Client({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  };
  const getJson = (c: Client, url: string, handler: string) =>
    c.fetch(url, { headers: { accept: "application/json, text/javascript, */*; q=0.01", "x-requested-with": "XMLHttpRequest", "x-pinterest-pws-handler": handler } }, (s, b) => {
      if (s === 404) return { gone: "not found" };
      if (s !== 200) return { retry: `HTTP ${s}` };
      return b.trim().startsWith("{") ? { ok: b } : { retry: "not JSON" };
    });

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, filtered = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function push(rows: Record<string, unknown>[], event: "pin" | "profile"): Promise<number> {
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

  const seen = new Set<string>();
  const keep = (p: Pin) => {
    const ok = !(input.skipPromoted ?? true) || !p.isPromoted ? !input.onlyWithLink || !!p.link : false;
    if (!ok) filtered++;
    return ok;
  };
  const summary: Record<string, unknown>[] = [];

  /** Pages through a pin list until the cap, a missing bookmark or an empty page. */
  async function pins(c: Client, source: string, handler: string, page: (bookmark: string | null) => string) {
    let got = 0, bookmark: string | null = null;
    for (let i = 0; i < 200 && got < perSource && !done(); i++) {
      const res = parsePinList((await getJson(c, page(bookmark), handler)) ?? "");
      if (!res || !res.pins.length) break;
      const fresh = res.pins.filter((p) => !seen.has(p.pinId));
      for (const p of fresh) seen.add(p.pinId);
      const rows = fresh.filter(keep).slice(0, perSource - got).map((p, k) => ({ type: "pin", ...p, source, rank: got + k + 1, scrapedAt: new Date().toISOString() }));
      got += await push(rows, "pin");
      if (!res.bookmark) break;
      bookmark = res.bookmark;
    }
    return got;
  }

  type Job = { kind: "search"; q: string } | Target;
  const jobs: Job[] = [...queries.map((q): Job => ({ kind: "search", q })), ...targets];
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
      const c = newClient();
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (done()) break;
        try {
          if (job.kind === "search") {
            const q = job.q;
            const src = `/search/pins/?q=${encodeURIComponent(q)}`;
            const n = await pins(c, `search: ${q}`, HANDLERS.search, (bm) => resourceUrl("BaseSearchResource", { query: q, scope: "pins", page_size: 50, bookmarks: bm ? [bm] : [] }, src));
            summary.push({ source: `search: ${q}`, pins: n });
            log.info(`Search "${q}": ${n} pins.`);
          } else if (job.kind === "profile") {
            const u = job.username;
            const prof = parseProfile((await getJson(c, resourceUrl("UserResource", { username: u, field_set_key: "profile" }, `/${u}/`), HANDLERS.user)) ?? "");
            if (!prof) {
              log.warning(`Profile not found: ${job.input}`);
              summary.push({ source: job.input, error: "profile not found" });
              continue;
            }
            await push([{ type: "profile", ...prof, source: job.input, scrapedAt: new Date().toISOString() }], "profile");
            let n = 0;
            if (profilePins) n = await pins(c, job.input, HANDLERS.user, (bm) => resourceUrl("UserActivityPinsResource", { username: u, page_size: 25, bookmarks: bm ? [bm] : [] }, `/${u}/_created/`));
            summary.push({ source: job.input, profile: true, pins: n });
            log.info(`Profile ${u}: ${prof.followers ?? "?"} followers${profilePins ? `, ${n} pins` : ""}.`);
          } else {
            const { username, slug } = job;
            const boardSrc = `/${username}/${slug}/`;
            const b = parseBoardId((await getJson(c, resourceUrl("BoardResource", { username, slug, field_set_key: "detailed" }, boardSrc), HANDLERS.board)) ?? "");
            if (!b) {
              log.warning(`Board not found: ${job.input}`);
              summary.push({ source: job.input, error: "board not found" });
              continue;
            }
            const n = await pins(c, job.input, HANDLERS.board, (bm) => resourceUrl("BoardFeedResource", { board_id: b.id, board_url: boardSrc, page_size: 25, bookmarks: bm ? [bm] : [] }, boardSrc));
            summary.push({ source: job.input, board: b.name, boardPins: b.pinCount, pins: n });
            log.info(`Board ${b.name ?? slug}: ${n} pins.`);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          log.warning(`Skipped ${"q" in job ? job.q : job.input}: ${msg}`);
          summary.push({ source: "q" in job ? job.q : job.input, error: msg });
          c.rotate();
        }
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { rows: delivered, filteredOut: filtered, stoppedBecause, sources: summary, requests: clients.reduce((n, c) => n + c.requests, 0), ipSwitches: clients.reduce((n, c) => n + c.rotations, 0), finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} rows delivered, ${filtered} pins left out by your filters (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (summary.length && summary.every((s) => "error" in s)) throw new Error("Pinterest didn't answer. Please try again in a few minutes.");
  await Actor.exit(delivered > 0 ? `${delivered} rows delivered. ${REVIEW_ASK}` : "Nothing matched. Check the links or loosen the filters.");
}
