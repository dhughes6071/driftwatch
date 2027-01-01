import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { openDb, startRun } from "../crawler/db.ts";
import { discover, domainFromLine } from "../crawler/discover.ts";
import { Throttle, checkStore, enrich, type Http } from "../crawler/enrich.ts";
import type { Manifest } from "../src/format.ts";
import { httpFetcher, search } from "../src/search.ts";
import { monitorKey } from "../src/monitor.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "shopify-test-"));

test("domain lists: Tranco CSV and Common Crawl reversed vertices", () => {
  assert.equal(domainFromLine("17,Example.COM\r", "tranco"), "example.com");
  assert.equal(domainFromLine("123\tuk.co.acme\t4", "cc"), "acme.co.uk");
  assert.equal(domainFromLine("5,shopify.com", "tranco"), null);
  assert.equal(domainFromLine("9\tcom.myshopify.foo\t1", "cc"), null);
  assert.equal(domainFromLine("garbage", "tranco"), null);
});

/** Fake web: each store answers like Shopify does in the case it represents. */
function fakeWeb(): Http & { calls: string[] } {
  const meta = (name: string, extra = {}) => JSON.stringify({ name, myshopify_domain: `${name.toLowerCase().replace(/\W/g, "")}.myshopify.com`, currency: "USD", country: "US", city: "Austin", province: "Texas", ships_to_countries: ["US"], published_products_count: 12, published_collections_count: 2, ...extra });
  const home = `<html lang="en"><a href="mailto:hi@shop.test">mail</a><a href="https://www.instagram.com/shoptest">ig</a><script>Shopify.theme = {"name":"x","schema_name":"Dawn"};</script><script src="https://static.klaviyo.com/a.js"></script>`;
  const products = JSON.stringify({ products: [{ product_type: "Tea", vendor: "Leaf", published_at: new Date().toISOString(), variants: [{ price: "15.00" }] }] });
  const pages: Record<string, { status: number | "ERR"; body?: string; finalUrl?: string }> = {
    "https://live.test/meta.json": { status: 200, body: meta("Live Tea") },
    "https://live.test/": { status: 200, body: home },
    "https://live.test/pages/contact": { status: 200, body: `<a href="tel:+15125550100">call</a>` },
    "https://live.test/products.json?limit=250": { status: 200, body: products },
    // Same shop on a second domain: published once.
    "https://alias.test/meta.json": { status: 200, body: meta("Live Tea") },
    "https://alias.test/": { status: 200, body: home },
    "https://alias.test/products.json?limit=250": { status: 200, body: products },
    "https://pw.test/meta.json": { status: 200, body: meta("Soon") },
    "https://pw.test/": { status: 200, body: "<body class='template-password'>", finalUrl: "https://pw.test/password" },
    "https://closed.test/meta.json": { status: 402 },
    "https://headless.test/meta.json": { status: 200, body: "<!DOCTYPE html>" },
    "https://noread.test/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /\n" },
    "https://slow.test/meta.json": { status: 429 },
    "https://gone.test/meta.json": { status: "ERR" },
  };
  const calls: string[] = [];
  return {
    calls,
    async get(url) {
      calls.push(url);
      const p = pages[url] ?? { status: 404 };
      return { status: p.status, body: p.body ?? "", finalUrl: p.finalUrl ?? url };
    },
  };
}

test("checkStore: each outcome", async () => {
  const web = fakeWeb();
  const go = (d: string) => checkStore(d, "2026-10-01T00:00:00.000Z", web, () => {});
  const live = await go("live.test");
  assert.equal(live.status, "live");
  assert.equal(live.record?.name, "Live Tea");
  assert.deepEqual(live.record?.emails, ["hi@shop.test"]);
  assert.deepEqual(live.record?.phones, ["+15125550100"]);
  assert.equal(live.record?.instagram, "https://www.instagram.com/shoptest");
  assert.equal(live.record?.theme, "Dawn");
  assert.deepEqual(live.record?.apps, ["Klaviyo"]);
  assert.equal(live.record?.productsAddedLast30Days, 1);
  assert.equal((await go("pw.test")).status, "password");
  assert.equal((await go("closed.test")).status, "closed");
  assert.equal((await go("headless.test")).status, "not_shopify");
  assert.equal((await go("noread.test")).status, "robots");
  assert.ok(!web.calls.includes("https://noread.test/meta.json"), "robots.txt said no, so meta.json is never requested");
  // A refusal on the catalog page retries the whole store rather than saving it half-empty.
  const half = fakeWeb();
  const realGet = half.get;
  half.get = async (u) => (u.endsWith("/products.json?limit=250") ? { status: 429, body: "", finalUrl: u } : realGet(u));
  assert.equal((await checkStore("live.test", "2026-10-01T00:00:00.000Z", half, () => {})).refused, true);
  // A cached robots.txt saves the request.
  const cached = fakeWeb();
  await checkStore("live.test", "2026-10-01T00:00:00.000Z", cached, () => {}, Date.now(), "User-agent: *\nDisallow: /admin\n");
  assert.ok(!cached.calls.includes("https://live.test/robots.txt"));
  assert.equal((await checkStore("live.test", "x", cached, () => {}, Date.now(), "User-agent: *\nDisallow: /\n")).status, "robots");
  const slow = await go("slow.test");
  assert.equal(slow.refused, true);
  assert.equal((await go("gone.test")).status, "error");
});

test("throttle: pauses on refusals, stops if they persist, recovers when clean", () => {
  const t = new Throttle(20);
  for (let i = 0; i < 200; i++) t.record(i < 30 ? 429 : 200, 0);
  assert.equal(t.limit, 10);
  assert.ok(t.pausedUntil > 0);
  for (let w = 0; w < 2; w++) for (let i = 0; i < 200; i++) t.record(i < 30 ? 430 : 200, 0);
  assert.equal(t.stopped, true);
  const ok = new Throttle(20);
  ok.limit = 5;
  for (let i = 0; i < 200; i++) ok.record(200, 0);
  assert.equal(ok.limit, 6);
});

test("discover -> enrich -> publish -> search, end to end", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  const list = join(dir, "vertices.txt.gz");
  const domains = ["live.test", "alias.test", "pw.test", "closed.test", "headless.test", "noread.test", "slow.test", "gone.test", "notshop.test"];
  writeFileSync(list, gzipSync(domains.map((d, i) => `${i}\t${d.split(".").reverse().join(".")}\t1`).join("\n")));
  const fakeDns = async (h: string) => (h.replace(/^www\./, "") === "notshop.test" ? ["93.184.216.34"] : ["23.227.38.32"]);

  // Two short runs: the second resumes where the first stopped.
  const first = await discover(db, { file: list, kind: "cc", budgetMs: Infinity, maxDomains: Infinity, concurrency: 4, resolve4: fakeDns });
  assert.equal(first.found, 8);
  assert.equal(first.finished, true);
  const again = await discover(db, { file: list, kind: "cc", budgetMs: Infinity, maxDomains: Infinity, concurrency: 4, resolve4: fakeDns });
  assert.equal(again.checked, 0, "a Common Crawl list is read once");

  const stats = await enrich(db, { budgetMs: Infinity, maxStores: Infinity, concurrency: 3, requestsPerSecond: 1000, secondTryMs: 5, http: fakeWeb() });
  assert.equal(stats.checked, 8);
  assert.equal(stats.outcomes.live, 2);
  assert.equal(stats.refusedStores, 1);
  const statuses = Object.fromEntries((db.prepare("SELECT domain, status FROM stores").all() as Array<{ domain: string; status: string }>).map((r) => [r.domain, r.status]));
  assert.equal(statuses["slow.test"], "new", "a refused store is retried later, not marked");
  assert.equal((db.prepare("SELECT fails FROM stores WHERE domain = 'slow.test'").get() as { fails: number }).fails, 1);
  assert.equal(statuses["pw.test"], "password");

  process.env.PUBLISH_LOCAL_DIR = join(dir, "kv");
  const { publish } = await import("../crawler/publish.ts");
  const pub = await publish(db);
  assert.equal(pub.totalStores, 1, "two domains of one shop are published once");
  delete process.env.PUBLISH_LOCAL_DIR;

  const manifest = JSON.parse(readFileSync(join(dir, "kv", "MANIFEST"), "utf8")) as Manifest;
  const all = await search(manifest, { maxResults: 10 }, httpFetcher);
  assert.equal(all.stores.length, 1);
  assert.equal((await search(manifest, { keywords: ["tea"], countries: ["us"], requireEmail: true, apps: ["klaviyo"], maxResults: 10 })).stores.length, 1);
  assert.equal((await search(manifest, { keywords: ["coffee"], maxResults: 10 })).stores.length, 0);
  assert.equal((await search(manifest, { requireSocials: ["tiktok"], maxResults: 10 })).stores.length, 0);
  assert.equal((await search(manifest, { seenAfter: "2999-01-01T00:00:00Z", maxResults: 10 })).stores.length, 0);
  assert.equal((await search(manifest, { sortBy: "mostProducts", minProducts: 10, maxProducts: 20, maxResults: 10 })).stores.length, 1);
  db.close();
});

test("search keeps only the top results for non-default sorts", async () => {
  const dir = tmp();
  const recs = Array.from({ length: 50 }, (_, i) => ({ domain: `s${i}.test`, name: `Store ${i}`, productCount: i, firstSeenAt: `2026-10-${String(1 + (i % 9)).padStart(2, "0")}T00:00:00Z`, productTypes: [], vendors: [], shipsToCountries: [], emails: [], phones: [], apps: [], productsAddedLast30Days: 0 }));
  writeFileSync(join(dir, "s0"), gzipSync(recs.map((r) => JSON.stringify(r)).join("\n")));
  const m: Manifest = { version: 1, indexedAt: "x", totalStores: 50, byCountry: {}, shards: [{ key: "s0", url: `file://${join(dir, "s0")}`, count: 50, newestFirstSeen: "2026-10-09", oldestFirstSeen: "2026-10-01" }] };
  const r = await search(m, { sortBy: "mostProducts", maxResults: 3 });
  assert.deepEqual(r.stores.map((s) => s.productCount), [49, 48, 47]);
  assert.equal(r.matched, 50);
});

test("monitor key ignores order and case", () => {
  assert.equal(monitorKey({ countries: ["US", "gb"] }, undefined), monitorKey({ countries: ["GB", "us"] }, undefined));
});

test("two runs starting in the same millisecond get different ids", () => {
  const db = openDb(join(tmp(), "runs.db"));
  const ids = Array.from({ length: 5 }, (_, i) => startRun(db, i % 2 ? "enrich" : "discover"));
  assert.equal(new Set(ids).size, 5);
  db.close();
});

test("a request that never answers can't hang the run (21 Nov 2026)", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  const list = join(dir, "vertices.txt.gz");
  const domains = ["stuck.test", "fine.test"];
  writeFileSync(list, gzipSync(domains.map((d, i) => `${i}\t${d.split(".").reverse().join(".")}\t1`).join("\n")));
  await discover(db, { file: list, kind: "cc", budgetMs: Infinity, maxDomains: Infinity, concurrency: 2, resolve4: async () => ["23.227.38.32"] });
  const web = fakeWeb();
  const hangs: Http = { get: (url) => (url.includes("stuck.test") ? new Promise(() => {}) : web.get(url)) };

  const started = Date.now();
  const stats = await enrich(db, { budgetMs: 60_000, maxStores: Infinity, concurrency: 2, requestsPerSecond: 1000, storeDeadlineMs: 200, secondTryMs: 5, http: hangs });
  assert.ok(Date.now() - started < 5_000, "the stuck store is given up on, not waited for");
  assert.equal(stats.checked, 2);
  const stuck = db.prepare("SELECT status, fails FROM stores WHERE domain = 'stuck.test'").get() as { status: string; fails: number };
  assert.equal(stuck.status, "error");
  assert.equal(stuck.fails, 1);
});

test("a newer list skips domains the finished older list covered", async () => {
  const dir = mkdtempSync(join(tmpdir(), "shopify-skip-"));
  const db = openDb(join(dir, "t.db"));
  const write = (name: string, names: string[]) => {
    const f = join(dir, name);
    writeFileSync(f, names.map((n, i) => `${i}\t${n}\t1`).join("\n") + "\n");
    return f;
  };
  const asked: string[] = [];
  const run = (file: string, skipFile?: string, maxDomains = Infinity) =>
    discover(db, { file, skipFile, kind: "cc", budgetMs: Infinity, maxDomains, concurrency: 1, resolve4: async (h) => { asked.push(h); return ["23.227.38.32"]; } });
  const older = write("old.txt", ["com.a", "com.a-b", "com.c", "net.z"]);
  const newer = write("new.txt", ["com.a", "com.a-b", "com.b", "com.c", "com.d", "org.x"]);

  // An older list that was not finished proves nothing, so everything is looked up.
  assert.equal((await run(write("new0.txt", ["com.a", "com.b"]), older)).checked, 2);

  await run(older);
  asked.length = 0;
  const r = await run(newer, older);
  assert.deepEqual(asked, ["b.com", "d.com", "x.org"]);
  assert.equal((r as { skipped: number }).skipped, 3);
  assert.equal(r.finished, true);

  // Resuming part-way still lines the two lists up.
  db.prepare("UPDATE progress SET position = 4, done = 0 WHERE source = 'cc:new.txt'").run();
  asked.length = 0;
  await run(newer, older);
  assert.deepEqual(asked, ["d.com", "x.org"]);

  // An unsorted list must cost extra lookups, never lose a domain.
  asked.length = 0;
  await run(write("messy.txt", ["com.q", "com.b", "com.a"]), older);
  assert.deepEqual(asked, ["q.com", "b.com", "a.com"]);
  db.close();
});

/** A Common Crawl list of n domains, d00000.test onwards, all on Shopify. */
function listOf(dir: string, n: number) {
  const file = join(dir, "vertices.txt");
  writeFileSync(file, Array.from({ length: n }, (_, i) => `${i}\ttest.d${String(i).padStart(5, "0")}\t1`).join("\n") + "\n");
  return file;
}
const dnsError = (code: string) => Object.assign(new Error(code), { code });

test("discovery waits out an internet outage and loses no domain (25 Dec 2026)", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  let lookups = 0;
  let down = false;
  let polls = 0;
  const r = await discover(db, {
    file: listOf(dir, 12_000), kind: "cc", budgetMs: Infinity, maxDomains: Infinity, concurrency: 50, retryMs: 1,
    // The line drops in the middle of the second batch.
    resolve4: async () => {
      if (++lookups === 7_000) down = true;
      if (down) throw dnsError("ETIMEOUT");
      return ["23.227.38.32"];
    },
    online: async () => {
      if (down && ++polls > 10) down = false;
      return !down;
    },
  });
  assert.ok(polls > 10, "it waited");
  assert.equal(r.found, 12_000);
  assert.equal(r.finished, true);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM stores").get() as { n: number }).n, 12_000);
  db.close();
});

test("discovery still offline when time runs out resumes at the same place", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  const file = listOf(dir, 12_000);
  let lookups = 0;
  const base = { file, kind: "cc" as const, maxDomains: Infinity, concurrency: 50, retryMs: 1 };
  const r = await discover(db, {
    ...base, budgetMs: 1_500,
    resolve4: async () => {
      if (++lookups > 7_000) throw dnsError("ECONNREFUSED");
      return ["23.227.38.32"];
    },
    online: async () => lookups <= 7_000,
  });
  assert.equal(r.finished, false);
  assert.deepEqual({ ...(db.prepare("SELECT position, done FROM progress").get() as object) }, { position: 5_000, done: 0 });

  const again = await discover(db, { ...base, budgetMs: Infinity, resolve4: async () => ["23.227.38.32"] });
  assert.equal(again.finished, true);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM stores").get() as { n: number }).n, 12_000);
  db.close();
});

test("a few domains that never answer don't hold discovery up; a definite no isn't asked again", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  const asked = new Map<string, number>();
  const r = await discover(db, {
    file: listOf(dir, 1_000), kind: "cc", budgetMs: Infinity, maxDomains: Infinity, concurrency: 50, retryMs: 60_000,
    resolve4: async (h) => {
      asked.set(h, (asked.get(h) ?? 0) + 1);
      if (h.endsWith("d00007.test")) throw dnsError("ETIMEOUT");
      throw dnsError(h.endsWith("d00008.test") ? "ESERVFAIL" : "ENOTFOUND");
    },
  });
  assert.equal(r.finished, true);
  assert.equal((r as { unanswered: number }).unanswered, 1);
  assert.equal(asked.get("d00007.test"), 2);
  assert.equal(asked.get("d00008.test"), 1);
  assert.equal(asked.get("d00009.test"), 1);
  db.close();
});

test("an outage doesn't mark stores as errors or save an empty robots.txt", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  const at = "2026-12-25T00:00:00.000Z";
  db.prepare("INSERT INTO stores (domain, source, first_seen, dns_seen, next_check) VALUES ('live.test', 'x', ?, ?, ?)").run(at, at, at);
  const row = () => db.prepare("SELECT status, fails, robots, next_check FROM stores").get() as { status: string; fails: number; robots: string | null; next_check: string };
  const dead: Http = { get: async (url) => ({ status: "ERR", body: "", finalUrl: url }) };
  const opts = { maxStores: Infinity, concurrency: 1, requestsPerSecond: 1000, onlinePollMs: 20, secondTryMs: 5 };

  // Down for the whole run.
  await enrich(db, { ...opts, budgetMs: 100, http: dead, online: async () => false });
  assert.equal(row().status, "new");
  assert.equal(row().fails, 0);
  assert.equal(row().robots, null);
  assert.ok(row().next_check <= new Date().toISOString(), "due again at once");

  // Online, the same failure is the store's own.
  await enrich(db, { ...opts, budgetMs: Infinity, http: dead, online: async () => true });
  assert.equal(row().status, "error");
  assert.equal(row().robots, null);

  // An empty robots.txt saved by an earlier outage is fetched again, not trusted.
  db.prepare("UPDATE stores SET robots = '', robots_at = ?, next_check = ?").run(new Date().toISOString(), at);
  const web = fakeWeb();
  await enrich(db, { ...opts, budgetMs: Infinity, http: web });
  assert.ok(web.calls.includes("https://live.test/robots.txt"));
  assert.equal(row().status, "live");
  db.close();
});

test("discovery keeps to its time budget when the connection flaps", async () => {
  const dir = tmp();
  const db = openDb(join(dir, "t.db"));
  let n = 0;
  const started = Date.now();
  const r = await discover(db, {
    file: listOf(dir, 50), kind: "cc", budgetMs: 200, maxDomains: Infinity, concurrency: 10, retryMs: 1,
    resolve4: async () => {
      await new Promise((ok) => setTimeout(ok, 2));
      throw dnsError("ETIMEOUT");
    },
    // Down when asked, up a moment later, every time.
    online: async () => n++ % 2 === 1,
  });
  assert.ok(Date.now() - started < 5_000);
  assert.equal(r.finished, false);
  assert.equal(r.position, 0);
  db.close();
});

/** One live store that is due, on a web where `fails(url)` says which requests get no answer. */
function oneStore(fails: (url: string) => boolean) {
  const db = openDb(join(tmp(), "t.db"));
  const at = "2026-12-25T00:00:00.000Z";
  db.prepare("INSERT INTO stores (domain, source, first_seen, dns_seen, next_check) VALUES ('live.test', 'x', ?, ?, ?)").run(at, at, at);
  const web = fakeWeb();
  const http: Http = { get: async (url) => (fails(url) ? { status: "ERR", body: "", finalUrl: url } : web.get(url)) };
  return {
    db,
    check: () => {
      db.prepare("UPDATE stores SET next_check = ?").run(at);
      return enrich(db, { budgetMs: Infinity, maxStores: Infinity, concurrency: 2, requestsPerSecond: 1000, secondTryMs: 5, http });
    },
    row: () => {
      const r = db.prepare("SELECT status, fails, next_check, record FROM stores").get() as { status: string; fails: number; next_check: string; record: string | null };
      return { status: r.status, fails: r.fails, days: (Date.parse(r.next_check) - Date.now()) / 86_400_000, emails: r.record ? (JSON.parse(r.record) as { emails: string[] }).emails : null };
    },
  };
}

test("one failed check on a poor connection doesn't drop a store: it is tried again (29-30 Dec 2026)", async () => {
  let n = 0;
  const t = oneStore(() => ++n === 1);
  const stats = await t.check();
  assert.equal(stats.triedAgain, 1);
  assert.equal(stats.checked, 1, "counted once");
  assert.equal(t.row().status, "live");
  assert.equal(t.row().fails, 0);
  t.db.close();
});

test("a store that answers without its home page keeps the details we had", async () => {
  let down = false;
  const t = oneStore((url) => down && url === "https://live.test/");
  await t.check();
  assert.deepEqual(t.row().emails, ["hi@shop.test"]);
  down = true;
  for (const fails of [1, 2]) {
    await t.check();
    const r = t.row();
    assert.equal(r.status, "live");
    assert.deepEqual(r.emails, ["hi@shop.test"]);
    assert.equal(r.fails, fails);
    assert.ok(r.days < 6, "looked at again soon");
  }
  // Three times in a row: that is how the store is now.
  await t.check();
  assert.deepEqual(t.row().emails, []);
  assert.equal(t.row().fails, 0);
  assert.ok(t.row().days > 20);
  t.db.close();
});

test("a store waiting for its second try when time runs out is due again at once, unmarked", async () => {
  const t = oneStore(() => true);
  const at = "2026-12-25T00:00:00.000Z";
  t.db.prepare("UPDATE stores SET next_check = ?").run(at);
  const http: Http = { get: async (url) => ({ status: "ERR", body: "", finalUrl: url }) };
  await enrich(t.db, { budgetMs: 200, maxStores: Infinity, concurrency: 1, requestsPerSecond: 1000, secondTryMs: 60_000, http });
  const r = t.row();
  assert.equal(r.status, "new");
  assert.equal(r.fails, 0);
  assert.ok(r.days <= 0);
  t.db.close();
});
