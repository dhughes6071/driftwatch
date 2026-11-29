import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { handleOf, htmlToText, isBlocked, toPost, toProfile, urls } from "../src/truth.ts";

const fx = (f: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${f}.json.gz`, import.meta.url))).toString("utf8"));

test("profile", () => {
  const p = toProfile(fx("lookup"));
  assert.equal(p.username, "realDonaldTrump");
  assert.equal(p.url, "https://truthsocial.com/@realDonaldTrump");
  assert.ok(p.followers! > 10_000_000 && p.verified);
  assert.ok(p.createdAt!.startsWith("2022-02-11"));
});

test("posts", () => {
  const list = fx("statuses");
  assert.equal(list.length, 20);
  const p = toPost(list[0]);
  assert.equal(p.postId, "117695616171059915");
  assert.match(p.text, /^Shannon Bream is having a show/);
  assert.equal(p.author, "realDonaldTrump");
  assert.ok(typeof p.likes === "number" && typeof p.retruths === "number");
  const img = toPost(list[2]);
  assert.equal(img.text, "");
  assert.equal(img.media.length, 1);
  assert.ok(img.media[0].url.startsWith("https://"));
});

test("handles, links and text", () => {
  assert.equal(handleOf("@realDonaldTrump"), "realDonaldTrump");
  assert.equal(handleOf("https://truthsocial.com/@JDVance/123"), "JDVance");
  assert.equal(handleOf("https://example.com/x"), null);
  assert.equal(urls.statuses("1", { maxId: "9", excludeReplies: true }), "https://truthsocial.com/api/v1/accounts/1/statuses?limit=40&exclude_replies=true&max_id=9");
  assert.equal(htmlToText("<p>a &amp; b</p><p>c<br>d</p>"), "a & b\n\nc\nd");
  assert.ok(isBlocked(200, "<!DOCTYPE html>") && !isBlocked(200, "[]"));
});
