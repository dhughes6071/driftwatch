import { test } from "node:test";
import assert from "node:assert/strict";
import { REVIEW_ASK, REVIEW_URL, finishMessage, relatedTip } from "../src/jobs/related.ts";

test("end-of-run tip: hospital Actor for clinical searches, searching every company otherwise", () => {
  assert.match(relatedTip(["RN", "ICU"]), /us-hospital-jobs/);
  assert.match(relatedTip(["Registered Nurse"]), /us-hospital-jobs/);
  assert.match(relatedTip(["software engineer"]), /Leave `companies` empty/);
  assert.match(relatedTip([])!, /Leave `companies` empty/);
  assert.equal(relatedTip(["engineer"], true), null);
  assert.match(relatedTip(["RN"], true)!, /us-hospital-jobs/);
  // "rn" inside a word is not a nurse search.
  assert.match(relatedTip(["frontend"]), /Leave `companies` empty/);
});

test("review request links to this Actor's Store page", () => {
  assert.match(REVIEW_ASK, /review/i);
  assert.match(REVIEW_ASK, /https:\/\/apify\.com\/viridian_layout_ea2\/company-career-site-jobs$/);
});

test("status message asks for a review only on milestone runs", () => {
  assert.equal(finishMessage(120, 1), "120 jobs delivered.");
  assert.equal(finishMessage(120, 4), "120 jobs delivered.");
  for (const n of [3, 10, 30]) {
    const m = finishMessage(120, n);
    assert.match(m, new RegExp(`^120 jobs delivered\\. That's ${n} successful runs`));
    assert.ok(m.endsWith(REVIEW_URL));
  }
  // Counter unavailable (0): no request.
  assert.equal(finishMessage(5, 0), "5 jobs delivered.");
});
