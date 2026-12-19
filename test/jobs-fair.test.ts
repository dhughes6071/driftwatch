import { test } from "node:test";
import assert from "node:assert/strict";
import { FairShare } from "../src/jobs/fair.ts";

/** Offer each company's jobs in full, one company after another, as boards answer. */
function run(max: number, sizes: number[]): number[] {
  const fair = new FairShare<number>(max, sizes.length);
  const got = sizes.map(() => 0);
  sizes.forEach((n, c) => {
    for (let i = 0; i < n && fair.wanted(c) > 0; i++) if (fair.offer(c, c) === "take") got[c]!++;
  });
  for (const c of fair.topUp()) got[c]!++;
  return got;
}

test("a big first company no longer takes the whole run", () => {
  assert.deepEqual(run(200, [500, 500, 500]), [67, 67, 66]);
});

test("places a small company can't fill go to the others", () => {
  assert.deepEqual(run(200, [500, 10, 500]), [123, 10, 67]);
  assert.deepEqual(run(200, [500, 0, 0]), [200, 0, 0]);
  assert.deepEqual(run(200, [0, 0, 500]), [0, 0, 200]);
});

test("the run always returns min(limit, everything found), in any order", () => {
  for (const max of [1, 2, 7, 50, 200]) {
    for (const sizes of [[3], [1, 1, 1], [0, 90, 4], [4, 0, 90], [90, 4, 0], [30, 30, 30, 30, 30], Array(40).fill(2)]) {
      const total = sizes.reduce((a, b) => a + b, 0);
      assert.equal(run(max, sizes).reduce((a, b) => a + b, 0), Math.min(max, total), `${max} of ${sizes}`);
    }
  }
});
