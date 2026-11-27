import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { approxAgeDays, formatDuration, hashtags, parseCount, parseDate, parseWatch, searchParams } from "../src/videos.ts";
import { videoDetails } from "../src/parse.ts";

const fx = (n: string) => JSON.parse(zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString());

test("watch-page details", () => {
  const w = parseWatch(fx("next-UF8uR6Z6KLc.json.gz"))!;
  assert.equal(w.title, "Steve Jobs' 2005 Stanford Commencement Address");
  assert.equal(w.publishedDate, "2008-03-07");
  assert.equal(w.viewCount, 49497873);
  assert.equal(w.likeCount, 581707);
  assert.equal(w.commentCount, 29000);
  assert.equal(w.commentCountText, "29K");
  assert.equal(w.channelName, "Stanford");
  assert.equal(w.channelSubscribers, 2220000);
  assert.equal(w.channelVerified, false);
  assert.ok(w.channelId?.startsWith("UC"));
  assert.ok(w.description && w.description.length > 20);
  const m = parseWatch(fx("next-R6yNUnRXZ64.json.gz"))!;
  assert.equal(m.channelName, "Marques Brownlee");
  assert.equal(m.channelVerified, true);
  assert.equal(m.channelHandle, "@mkbhd");
  assert.equal(m.publishedDate, "2026-09-10");
  assert.equal(m.likeCount, 223236);
  assert.equal(parseWatch({}), null);
});

test("player details", () => {
  const d = videoDetails(fx("player-android.json.gz"), "8jPQjjsBbIc");
  assert.equal(d.durationSeconds, 740);
  assert.equal(formatDuration(740), "12:20");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.ok(d.keywords.length > 0);
});

test("helpers", () => {
  assert.equal(parseCount("2.22M subscribers"), 2220000);
  assert.equal(parseCount("49,497,873 views"), 49497873);
  assert.equal(parseCount("No views"), 0);
  assert.equal(parseDate("Streamed live on Sep 10, 2026"), "2026-09-10");
  assert.equal(parseDate("Premiered Jan 2, 2025"), "2025-01-02");
  assert.equal(parseDate("18 hours ago"), null);
  assert.deepEqual(hashtags("Great #iPhone review #tech and #tech again #a"), ["#iPhone", "#tech"]);
  assert.equal(approxAgeDays("3 weeks ago"), 21);
  assert.equal(approxAgeDays("Streamed 2 years ago"), 730);
  assert.equal(approxAgeDays("Premieres tomorrow"), null);
});

test("search filter parameter matches YouTube's own values", () => {
  assert.equal(searchParams("relevance", "any", "any"), "EgIQAQ==");
  assert.equal(searchParams("date", "any", "any"), "CAISAhAB");
  assert.equal(searchParams("relevance", "week", "any"), "EgQIAxAB");
  assert.equal(searchParams("views", "today", "any"), "CAMSBAgCEAE=");
  assert.equal(searchParams("relevance", "any", "over20"), "EgQQARgC");
});
