/**
 * Discover Shopify stores by DNS -- runs on the Mac mini, costs nothing.
 *
 *   node --experimental-strip-types actors/shopify-stores/crawler/discover.ts --tranco data/lists/top-1m.csv
 *   node --experimental-strip-types actors/shopify-stores/crawler/discover.ts --cc data/lists/cc-domain-vertices.txt.gz --hours 6
 *
 * A store on its own domain points that domain (or www.) at Shopify's
 * storefront addresses, 23.227.38.0/24. So: read a list of domains, resolve
 * each, keep the ones that land on Shopify. Measured 14 Oct 2026: 1.4% of
 * Common Crawl's 133M domains, ~520 lookups a second.
 *
 * Resumable: progress is saved every few thousand domains, and the next run
 * of the same list starts there. --hours stops cleanly inside a time budget,
 * so the 133M-domain list can be spread over several nights.
 *
 * --skip <older list> leaves out domains an earlier, finished Common Crawl list
 * already covered: about three quarters of a new list (measured 23 Dec 2026).
 *
 * A lookup that gets no answer is not a "no": it is asked again, and when the
 * internet is down the run waits, or stops and resumes at the same place.
 */
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { promises as dns } from "node:dns";
import { basename } from "node:path";
import { finishRun, log, openDb, startRun, type Db } from "./db.ts";
import { isOnline, waitOnline, type Online } from "./online.ts";

/** Shopify's storefront range (shops.myshopify.com). */
export const isShopifyIp = (ip: string) => ip.startsWith("23.227.38.");

/**
 * DNS replies that settle a domain. Anything else (a timeout, a refused connection)
 * means nobody answered. SERVFAIL counts as settled: the resolver was reached and
 * the domain's own servers are broken (about 1% of domains).
 */
const SETTLED = new Set(["ENOTFOUND", "ENODATA", "ESERVFAIL"]);
/** Normally 0.1-0.5% of domains get no answer (measured 29 Dec 2026); more than this means our connection is bad. */
const TOO_MANY_UNANSWERED = 0.05;
/** While the connection is up but losing lookups, ask again this many times before moving on. */
const MAX_RETRIES = 5;

/** "1,google.com\r" (Tranco) or "123\tcom.example\t4" (Common Crawl, reversed) -> "google.com" / "example.com". */
export function domainFromLine(line: string, kind: "tranco" | "cc"): string | null {
  let d: string | undefined;
  if (kind === "tranco") d = line.split(",")[1];
  else {
    const rev = line.split("\t")[1];
    d = rev?.split(".").reverse().join(".");
  }
  d = d?.trim().toLowerCase().replace(/\.$/, "");
  if (!d || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) || d.length > 253) return null;
  // Shopify's own hosts are not stores.
  if (/(^|\.)(shopify|myshopify|shopifycdn|shopifycloud)\.com$/.test(d)) return null;
  return d;
}

/** Lines of a plain or gzipped text file. */
function readLines(file: string) {
  const input = createReadStream(file);
  const lines = createInterface({ input: file.endsWith(".gz") ? input.pipe(createGunzip()) : input, crlfDelay: Infinity });
  return { lines, close: () => { lines.close(); input.destroy(); } };
}

/**
 * Answers "was this name in the older list?" by walking both lists side by side,
 * so 130M names never sit in memory. Needs both sorted by reversed domain, as
 * Common Crawl publishes them. If either turns out not to be, it stops skipping:
 * looking a domain up twice is harmless, missing one is not.
 */
export function olderList(file: string) {
  const { lines, close } = readLines(file);
  const it = lines[Symbol.asyncIterator]();
  let cur: string | null = "";
  let asked = "";
  let broken = false;
  const giveUp = (which: string) => {
    broken = true;
    log(`the ${which} list is not sorted; no longer skipping domains`);
    return false;
  };
  return {
    close,
    async has(name: string): Promise<boolean> {
      if (broken) return false;
      if (name < asked) return giveUp("new");
      asked = name;
      while (cur !== null && cur < name) {
        const n = await it.next();
        const next: string | null = n.done ? null : (n.value.split("\t")[1] ?? "").trim();
        if (next !== null && next < cur) return giveUp("older");
        cur = next;
      }
      return cur === name;
    },
  };
}

export interface DiscoverOptions {
  /** An older Common Crawl list: domains in it are not looked up again. Ignored unless it was read to the end. */
  skipFile?: string;
  file: string;
  kind: "tranco" | "cc";
  /** Stop after this long (ms), saving progress. */
  budgetMs: number;
  /** Stop after this many domains in this run. */
  maxDomains: number;
  concurrency: number;
  resolve4?: (host: string) => Promise<string[]>;
  /** Replaced in tests. */
  online?: Online;
  /** Pause between retries while the connection is bad (default 30 s). */
  retryMs?: number;
}

export async function discover(db: Db, o: DiscoverOptions) {
  const source = o.kind === "tranco" ? "tranco" : `cc:${basename(o.file)}`;
  const prog = db.prepare("SELECT position, done FROM progress WHERE source = ?").get(source) as { position: number; done: number } | undefined;
  if (prog?.done && o.kind === "cc") {
    log(`${source} was already read to the end; nothing to do (delete its progress row to start over).`);
    return { source, checked: 0, found: 0, newStores: 0, position: prog.position, finished: true };
  }
  // Tranco changes daily, so a finished pass starts over; Common Crawl lists are read once.
  const start = prog && !prog.done ? prog.position : 0;
  const run = startRun(db, "discover");
  const t0 = Date.now();

  const resolver = new dns.Resolver({ timeout: 3000, tries: 1 });
  resolver.setServers(["1.1.1.1", "8.8.8.8", "9.9.9.9", "1.0.0.1"]);
  const resolve4 = o.resolve4 ?? ((h: string) => resolver.resolve4(h));
  const online = o.online ?? (o.resolve4 ? async () => true : isOnline);
  const retryMs = o.retryMs ?? 30_000;
  const outOfTime = () => Date.now() - t0 > o.budgetMs;
  /** null = no answer, so we don't know. */
  const onShopify = async (d: string): Promise<boolean | null> => {
    let unanswered = false;
    for (const host of [d, `www.${d}`]) {
      try {
        if ((await resolve4(host)).some(isShopifyIp)) return true;
      } catch (err) {
        if (!SETTLED.has((err as NodeJS.ErrnoException).code ?? "")) unanswered = true;
      }
    }
    return unanswered ? null : false;
  };

  const now = () => new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO stores (domain, source, first_seen, dns_seen, next_check) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET dns_seen = excluded.dns_seen
  `);
  const exists = db.prepare("SELECT 1 FROM stores WHERE domain = ?");
  const saveProgress = db.prepare(`
    INSERT INTO progress (source, position, done, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET position = excluded.position, done = excluded.done, updated_at = excluded.updated_at
  `);

  const { lines, close } = readLines(o.file);
  let older: ReturnType<typeof olderList> | undefined;
  if (o.skipFile && o.kind === "cc") {
    const name = basename(o.skipFile);
    const p = db.prepare("SELECT done FROM progress WHERE source = ?").get(`cc:${name}`) as { done: number } | undefined;
    if (p?.done) {
      older = olderList(o.skipFile);
      log(`${source}: skipping domains already checked from ${name}`);
    } else log(`${source}: ${name} was never read to the end, so nothing is skipped`);
  }

  let skipped = 0;
  let position = 0;
  /** Everything up to here has been looked up; only this is ever saved. */
  let savedPosition = start;
  let unanswered = 0;
  let checked = 0;
  let found = 0;
  let newStores = 0;
  let finished = true;
  let batch: string[] = [];

  /** Looks up some domains; returns the ones nobody answered for. */
  const lookUp = async (domains: string[], hits: string[]) => {
    const noAnswer: string[] = [];
    let k = 0;
    await Promise.all(
      Array.from({ length: Math.min(o.concurrency, domains.length) }, async () => {
        while (k < domains.length) {
          const d = domains[k++];
          const r = await onShopify(d);
          if (r === null) noAnswer.push(d);
          else if (r) hits.push(d);
        }
      }),
    );
    return noAnswer;
  };

  /** False when the internet was down until time ran out: the batch is then left for the next run. */
  const flush = async (): Promise<boolean> => {
    const hits: string[] = [];
    let left = await lookUp(batch, hits);
    for (let tries = 0; left.length && tries < MAX_RETRIES; tries++) {
      const bad = left.length > batch.length * TOO_MANY_UNANSWERED;
      // A few silent domains are normal: one more try settles most of them.
      if (!bad && tries > 0) break;
      if (!(await online())) {
        if (!(await waitOnline(online, outOfTime, retryMs)) || outOfTime()) return false;
        tries = -1; // It was the outage, not the domains: start counting again.
      } else if (bad) {
        if (outOfTime()) return false;
        log(`${source}: no answer for ${left.length} of ${batch.length} domains; asking again`);
        await new Promise((r) => setTimeout(r, retryMs));
      }
      left = await lookUp(left, hits);
    }
    unanswered += left.length;
    checked += batch.length;
    const at = now();
    // IMMEDIATE takes the write lock up front. A default (deferred) transaction
    // reads first and then upgrades to a write, and if the enrich process wrote
    // in between, SQLite fails the upgrade at once with SQLITE_BUSY -- no
    // busy_timeout applies (crashed this way on 16 Oct 2026, 3M domains in).
    db.transaction(() => {
      for (const d of hits) {
        if (!exists.get(d)) newStores++;
        upsert.run(d, source, at, at, at);
      }
      saveProgress.run(source, position, 0, at);
    }).immediate();
    savedPosition = position;
    found += hits.length;
    batch = [];
    return true;
  };

  for await (const line of lines) {
    position++;
    if (position <= start) continue;
    if (older && (await older.has((line.split("\t")[1] ?? "").trim()))) {
      skipped++;
      continue;
    }
    const d = domainFromLine(line, o.kind);
    if (d) batch.push(d);
    if (batch.length >= 5_000) {
      if (!(await flush())) {
        finished = false;
        batch = [];
        break;
      }
      if (checked % 100_000 < 5_000) {
        const rate = checked / ((Date.now() - t0) / 1000);
        log(`${source}: line ${position.toLocaleString()}, checked ${checked.toLocaleString()}, Shopify ${found.toLocaleString()} (${newStores.toLocaleString()} new), ${rate.toFixed(0)}/s`);
      }
      if (Date.now() - t0 > o.budgetMs || checked >= o.maxDomains) {
        finished = false;
        break;
      }
    }
  }
  if (batch.length && !(await flush())) finished = false;
  if (finished) savedPosition = position;
  close();
  older?.close();
  saveProgress.run(source, savedPosition, finished ? 1 : 0, now());
  const stats = { source, startedAt: start, position: savedPosition, skipped, checked, unanswered, found, newStores, finished, secs: Math.round((Date.now() - t0) / 1000) };
  finishRun(db, run, stats);
  log(`done: ${JSON.stringify(stats)}`);
  return stats;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const tranco = arg("tranco");
  const cc = arg("cc");
  if (!tranco === !cc) {
    console.error("Usage: discover.ts --tranco <top-1m.csv> | --cc <domain-vertices.txt.gz> [--skip <older list>] [--hours 6] [--max 1000000] [--concurrency 200]");
    process.exit(2);
  }
  const db = openDb();
  await discover(db, {
    file: (tranco ?? cc)!,
    kind: tranco ? "tranco" : "cc",
    skipFile: arg("skip"),
    budgetMs: Number(arg("hours") ?? 24) * 3_600_000,
    maxDomains: Number(arg("max") ?? Infinity),
    concurrency: Number(arg("concurrency") ?? 200),
  });
  db.close();
}
