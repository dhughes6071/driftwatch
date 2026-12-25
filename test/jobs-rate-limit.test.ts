import { test } from "node:test";
import assert from "node:assert/strict";
import { getJsonStrict, MinuteBudget } from "../src/jobs/strict-fetch.ts";

function clock(start = 600_000) {
  let t = start;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

test("a budget is spent at once, then waits for the next clock minute", async () => {
  const c = clock();
  const b = new MinuteBudget({ perMinute: 3, ...c });
  const at: number[] = [];
  for (let i = 0; i < 7; i++) {
    await b.take();
    at.push(c.now() - 600_000);
  }
  assert.deepEqual(at, [0, 0, 0, 61_000, 61_000, 61_000, 121_000]);
});

test("a 429 waits for the next minute and asks again; a board refused throughout is counted", async () => {
  const real = globalThis.fetch;
  const c = clock(600_000 + 20_000);
  const b = new MinuteBudget({ perMinute: 450, ...c });
  let n = 0;
  try {
    globalThis.fetch = (async () => (n++ === 0 ? new Response("", { status: 429 }) : Response.json({ jobs: [] }))) as typeof fetch;
    assert.deepEqual(await getJsonStrict("https://x.test", { userAgent: "t", pacer: b }), { jobs: [] });
    assert.equal(c.now(), 661_000);
    globalThis.fetch = (async () => new Response("", { status: 429 })) as typeof fetch;
    await assert.rejects(getJsonStrict("https://x.test", { userAgent: "t", pacer: b }), /429/);
    assert.equal(b.unanswered, 1);
  } finally {
    globalThis.fetch = real;
  }
});

test("a full run lets go of the boards still waiting", async () => {
  const b = new MinuteBudget({ perMinute: 1, now: () => 600_000, sleep: () => new Promise((r) => setTimeout(r, 1)) });
  await b.take();
  const waiting = b.take();
  b.close();
  await assert.rejects(waiting, /already has what it needs/);
});
