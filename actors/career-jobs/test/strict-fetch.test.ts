import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { getJsonStrict, HttpError, Pacer } from "../../../src/jobs/strict-fetch.ts";
import { greenhouseNames } from "../crawler/crawl.ts";

/** A clock that only moves when someone sleeps. */
function clock() {
  let t = 1_000_000;
  const slept: number[] = [];
  return { now: () => t, slept, sleep: async (ms: number) => void (slept.push(ms), (t += ms)) };
}

async function withFetch<T>(answers: Array<Response | Error>, fn: (calls: () => number) => Promise<T>) {
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async () => {
    const a = answers[Math.min(n++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return a.clone();
  }) as typeof fetch;
  try {
    return await fn(() => n);
  } finally {
    globalThis.fetch = real;
  }
}

const get = (pacer: Pacer) => getJsonStrict<{ a: number }>("https://x.test/", { userAgent: "t", pacer });
const ok = () => Response.json({ a: 1 });
const status = (s: number, headers = {}) => new Response("no", { status: s, headers });

test("requests are spaced out, across workers", async () => {
  const c = clock();
  const p = new Pacer({ perSecond: 4, ...c });
  const at: number[] = [];
  for (let i = 0; i < 5; i++) {
    await p.take();
    at.push(c.now());
  }
  assert.deepEqual(at.map((t) => t - at[0]), [0, 250, 500, 750, 1000]);

  const real = new Pacer({ perSecond: 100 });
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 21 }, () => real.take()));
  assert.ok(Date.now() - t0 >= 190, "21 at once still take 20 gaps");
});

test("a 429 pauses the host, honours Retry-After, then succeeds", async () => {
  const c = clock();
  const p = new Pacer({ perSecond: 4, ...c });
  await withFetch([status(429), status(429, { "retry-after": "90" }), ok()], async (calls) => {
    assert.deepEqual(await get(p), { a: 1 });
    assert.equal(calls(), 3);
  });
  assert.deepEqual(c.slept, [30_000, 90_000]);
  assert.equal(p.refused, 2);
});

test("network errors, 5xx and broken JSON are retried; a 404 is not", async () => {
  const p = () => new Pacer({ perSecond: 4, ...clock() });
  await withFetch([new TypeError("fetch failed"), status(503), ok()], async () => assert.deepEqual(await get(p()), { a: 1 }));
  await withFetch([new Response("<html>"), ok()], async () => assert.deepEqual(await get(p()), { a: 1 }));
  await withFetch([status(404)], async (calls) => {
    await assert.rejects(get(p()), (e) => e instanceof HttpError && e.status === 404);
    assert.equal(calls(), 1);
  });
  await withFetch([status(503)], async (calls) => {
    await assert.rejects(get(p()), /HTTP 503/);
    assert.equal(calls(), 3);
  });
});

test("a host that keeps refusing is left alone", async () => {
  const p = new Pacer({ perSecond: 4, maxGiveUps: 2, ...clock() });
  await withFetch([status(429)], async (calls) => {
    await assert.rejects(get(p), /HTTP 429/);
    await assert.rejects(get(p), /HTTP 429/);
    assert.equal(calls(), 8);
    await assert.rejects(get(p), /not asked/);
    assert.equal(calls(), 8);
  });
});

test("board names: a refusal is not cached, an old name survives it, and missing names are asked for again", async () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE company_names (ats TEXT NOT NULL, company TEXT NOT NULL, name TEXT, fetched_at TEXT NOT NULL, PRIMARY KEY (ats, company))");
  const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
  const put = db.prepare("INSERT INTO company_names VALUES ('greenhouse', ?, ?, ?)");
  put.run("fresh", "Fresh Inc", ago(5));
  put.run("old", "Old Inc", ago(31));
  put.run("missing", null, ago(28));
  put.run("gone", null, ago(1));
  const asked: string[] = [];
  const names = await greenhouseNames(
    db,
    ["fresh", "old", "missing", "gone", "refused"].map((slug) => ({ ats: "greenhouse" as const, slug })),
    async (slug) => {
      asked.push(slug);
      if (slug === "missing") return "Missing Inc";
      throw new HttpError(429);
    },
  );
  assert.deepEqual(asked.sort(), ["missing", "old", "refused"]);
  assert.equal(names.get("greenhouse:old"), "Old Inc");
  assert.equal(names.get("greenhouse:missing"), "Missing Inc");
  assert.equal(names.get("greenhouse:gone"), "gone");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM company_names WHERE company = 'refused'").pluck().get(), 0);
  db.close();
});
