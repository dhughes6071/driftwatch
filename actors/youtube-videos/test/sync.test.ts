import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("client.ts and parse.ts are identical to actors/youtube-transcripts/src", () => {
  for (const f of ["client.ts", "parse.ts"]) {
    assert.equal(
      readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"),
      readFileSync(new URL(`../../youtube-transcripts/src/${f}`, import.meta.url), "utf8"),
      `${f} differs from actors/youtube-transcripts/src/${f}; copy it over`,
    );
  }
});
