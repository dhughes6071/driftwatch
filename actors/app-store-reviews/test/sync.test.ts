/**
 * app-store-reviews runs the google-play-reviews code unchanged; only its .actor/
 * config differs (FIXED_STORE=appStore). Keep src/ identical to actors/google-play-reviews/src/.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("src/ is identical to actors/google-play-reviews/src/", () => {
  const ours = readdirSync(new URL("../src/", import.meta.url)).sort();
  const theirs = readdirSync(new URL("../../google-play-reviews/src/", import.meta.url)).sort();
  assert.deepEqual(ours, theirs);
  for (const f of ours) {
    assert.equal(
      readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"),
      readFileSync(new URL(`../../google-play-reviews/src/${f}`, import.meta.url), "utf8"),
      `${f} differs from actors/google-play-reviews/src/${f}; copy it over`,
    );
  }
});

test("each listing fixes its store", () => {
  for (const [dir, store] of [["app-store-reviews", "appStore"], ["google-play-reviews", "googlePlay"]]) {
    const actor = JSON.parse(readFileSync(new URL(`../../${dir}/.actor/actor.json`, import.meta.url), "utf8"));
    assert.equal(actor.environmentVariables.FIXED_STORE, store);
    assert.equal(actor.environmentVariables.STORE_LISTING, actor.name);
  }
});
