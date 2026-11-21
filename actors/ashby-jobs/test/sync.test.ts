/**
 * ashby-jobs runs the Career Site Jobs API code unchanged; only its .actor/ config
 * differs (FIXED_SOURCES=ashby). Keep src/ identical to actors/career-jobs/src/.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("src/ is identical to actors/career-jobs/src/", () => {
  const ours = readdirSync(new URL("../src/", import.meta.url)).sort();
  const theirs = readdirSync(new URL("../../career-jobs/src/", import.meta.url)).sort();
  assert.deepEqual(ours, theirs);
  for (const f of ours) {
    assert.equal(
      readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"),
      readFileSync(new URL(`../../career-jobs/src/${f}`, import.meta.url), "utf8"),
      `${f} differs from actors/career-jobs/src/${f}; copy it over`,
    );
  }
});

test("the Actor fixes the platform to Ashby", () => {
  const actor = JSON.parse(readFileSync(new URL("../.actor/actor.json", import.meta.url), "utf8"));
  assert.equal(actor.environmentVariables.FIXED_SOURCES, "ashby");
  assert.equal(actor.environmentVariables.STORE_LISTING, actor.name);
  const input = JSON.parse(readFileSync(new URL("../.actor/input_schema.json", import.meta.url), "utf8"));
  assert.equal(input.properties.sources, undefined, "a sources field would let callers override the platform");
});
