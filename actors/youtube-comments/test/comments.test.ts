import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import zlib from "node:zlib";
import { commentsEntry, countFromText, parseCommentPage } from "../src/comments.ts";

const fx = (n: string) => JSON.parse(zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString());

test("entry token and title from a video's /next answer", () => {
  const e = commentsEntry(fx("next-video.json.gz"));
  assert.ok(e.token && e.token.length > 40);
  assert.equal(e.title, "Steve Jobs' 2005 Stanford Commencement Address");
  const off = commentsEntry(fx("next-comments-off.json.gz"));
  assert.equal(off.token, null);
  assert.ok(off.title?.startsWith("Baby Shark"));
});

test("first comment page: comments, reply tokens, paging, header", () => {
  const p = parseCommentPage(fx("comments-page1.json.gz"));
  assert.equal(p.comments.length, 20);
  assert.equal(p.totalText, "29,445");
  assert.ok(p.sortTokens.top && p.sortTokens.newest);
  assert.ok(p.next);
  const c = p.comments[0];
  assert.equal(c.commentId, "UgyNg3HEKN3FA4sKxgx4AaABAg");
  assert.equal(c.text, "Who is listening to this in 2026?");
  assert.equal(c.author, "@noyonbaishnab4175");
  assert.equal(c.likeCount, 12000);
  assert.equal(c.likeCountText, "12K");
  assert.equal(c.replyCount, 706);
  assert.equal(c.publishedTimeText, "2 years ago");
  assert.equal(c.isEdited, true);
  assert.equal(c.replyLevel, 0);
  assert.ok(p.replyTokens.has(c.commentId));
  assert.ok(p.comments.every((x) => x.replyCount === 0 || p.replyTokens.has(x.commentId)));
});

test("reply page and newest page", () => {
  const r = parseCommentPage(fx("replies-page.json.gz"));
  assert.equal(r.comments.length, 10);
  assert.ok(r.comments.every((x) => x.replyLevel === 1));
  assert.ok(r.next, "more replies token");
  assert.equal(r.replyTokens.size, 0);
  const n = parseCommentPage(fx("comments-newest.json.gz"));
  assert.equal(n.comments.length, 20);
  assert.ok(n.comments.some((x) => /hours? ago|minutes? ago|days? ago/.test(x.publishedTimeText ?? "")));
});

test("countFromText", () => {
  assert.equal(countFromText("12K"), 12000);
  assert.equal(countFromText("1.2M"), 1200000);
  assert.equal(countFromText("706"), 706);
  assert.equal(countFromText("1,234"), 1234);
  assert.equal(countFromText(""), 0);
  assert.equal(countFromText(null), null);
});

test("client.ts and parse.ts are identical to actors/youtube-transcripts/src", () => {
  for (const f of ["client.ts", "parse.ts"]) {
    assert.equal(
      readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"),
      readFileSync(new URL(`../../youtube-transcripts/src/${f}`, import.meta.url), "utf8"),
      `${f} differs from actors/youtube-transcripts/src/${f}; copy it over`,
    );
  }
  assert.ok(readdirSync(new URL("../src/", import.meta.url)).includes("comments.ts"));
});
