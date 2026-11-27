import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { parsePinList, parseProfile, parseTarget, resourceUrl } from "../src/pinterest.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("links and usernames", () => {
  assert.deepEqual(parseTarget("https://www.pinterest.com/marthastewart/"), { kind: "profile", username: "marthastewart", input: "https://www.pinterest.com/marthastewart/" });
  assert.deepEqual(parseTarget("marthastewart"), { kind: "profile", username: "marthastewart", input: "marthastewart" });
  assert.equal(parseTarget("https://www.pinterest.com/marthastewart/_created/")?.kind, "profile");
  assert.deepEqual(parseTarget("https://pinterest.com/marthastewart/letscelebrate-pin-party/"), { kind: "board", username: "marthastewart", slug: "letscelebrate-pin-party", input: "https://pinterest.com/marthastewart/letscelebrate-pin-party/" });
  assert.equal(parseTarget("https://www.pinterest.com/search/pins/?q=x"), null);
  assert.equal(parseTarget("https://example.com/user/"), null);
  const u = new URL(resourceUrl("BaseSearchResource", { query: "a b" }, "/search/pins/?q=a%20b"));
  assert.equal(u.searchParams.get("source_url"), "/search/pins/?q=a%20b");
  assert.deepEqual(JSON.parse(u.searchParams.get("data")!), { options: { query: "a b" }, context: {} });
});

test("search answer", () => {
  const r = parsePinList(raw("search.txt.gz"))!;
  assert.equal(r.pins.length, 45, "the story card is skipped");
  assert.ok(r.bookmark && r.bookmark.length > 20);
  const p = r.pins.find((x) => x.domain === "etsy.com")!;
  assert.ok(p.url.startsWith("https://www.pinterest.com/pin/e1_"));
  assert.ok(p.link?.startsWith("https://www.etsy.com/"));
  assert.ok(p.imageUrl?.startsWith("https://i.pinimg.com/originals/"));
  assert.equal(p.reactions, 415);
  assert.equal(p.pinnerUsername, "HuliRecipes");
  assert.ok(p.createdAt?.startsWith("2026-08-29"));
  assert.ok(p.productName);
  assert.equal(parsePinList("nope"), null);
});

test("board feed and profile", () => {
  const b = parsePinList(raw("boardfeed.txt.gz"))!;
  assert.ok(b.pins.length >= 20 && b.bookmark);
  const pr = parseProfile(raw("user.txt.gz"))!;
  assert.equal(pr.username, "marthastewart");
  assert.ok(pr.followers! > 1_000_000 && pr.pins! > 10_000 && pr.boards! > 100);
  assert.equal(pr.domain, "marthastewart.com");
  assert.equal(pr.domainVerified, true);
  assert.equal(parseProfile("{}"), null);
});
