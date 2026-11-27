import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { appleParseLookup, appleParseRss, appleRssUrl, gpParseDetails, gpParseReviews, gpReviewsBody, parseApp } from "../src/stores.ts";
import { SeenIds, monitorKey } from "../src/monitor.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("parseApp reads links, package names and ids", () => {
  assert.deepEqual(parseApp("https://play.google.com/store/apps/details?id=com.spotify.music&hl=en"), { store: "googlePlay", id: "com.spotify.music", input: "https://play.google.com/store/apps/details?id=com.spotify.music&hl=en" });
  assert.equal(parseApp("com.whatsapp")?.store, "googlePlay");
  assert.equal(parseApp("com.example.app")?.id, "com.example.app");
  assert.equal(parseApp("spotify.com"), null);
  assert.deepEqual(parseApp("https://apps.apple.com/us/app/spotify-music-and-podcasts/id324684580"), { store: "appStore", id: "324684580", input: "https://apps.apple.com/us/app/spotify-music-and-podcasts/id324684580" });
  assert.equal(parseApp("id324684580")?.id, "324684580");
  assert.equal(parseApp("324684580")?.store, "appStore");
  assert.equal(parseApp("https://example.com/x"), null);
});

test("Google Play reviews request and answer", () => {
  const body = decodeURIComponent(gpReviewsBody("com.spotify.music", "newest", 150, null, 1).slice(6));
  assert.deepEqual(JSON.parse(JSON.parse(body)[0][0][1]), [null, null, [2, 2, [150, null, null], null, [null, 1]], ["com.spotify.music", 7]]);
  const p = gpParseReviews(raw("gp-reviews.txt.gz"), "com.spotify.music", "en")!;
  assert.equal(p.reviews.length, 150);
  assert.ok(p.next && p.next.length > 50);
  const r = p.reviews[0];
  assert.equal(r.userName, "Kiran Miglani");
  assert.equal(r.rating, 5);
  assert.equal(r.text, "it has toooooo much ads");
  assert.equal(r.appVersion, "9.1.98.621");
  assert.ok(r.date!.startsWith("2026-11-2"));
  const replied = p.reviews.filter((x) => x.replyText);
  assert.ok(replied.length > 0 && replied[0].replyDate);
  assert.equal(gpParseReviews(")]}'\n\n[[\"wrb.fr\",\"UsvDTd\",null,null,null,[5]]]", "x", "en")!.reviews.length, 0);
  assert.equal(gpParseReviews("<html>nope</html>", "x", "en"), null);
});

test("Google Play app details", () => {
  const d = gpParseDetails(raw("gp-details.html.gz"), "com.spotify.music", "u")!;
  assert.equal(d.title, "Spotify: Music and Podcasts");
  assert.equal(d.developer, "Spotify AB");
  assert.ok(d.rating! > 4 && d.ratingCount! > 1e7);
  assert.equal(d.installs, "1,000,000,000+");
  assert.equal(d.genre, "Music & Audio");
  assert.equal(Object.keys(d.histogram!).length, 5);
  assert.equal(d.price, 0);
  assert.equal(gpParseDetails("<html></html>", "x", "u"), null);
});

test("App Store RSS and lookup", () => {
  assert.equal(appleRssUrl("324684580", "GB", 3, "helpful"), "https://itunes.apple.com/gb/rss/customerreviews/page=3/id=324684580/sortby=mosthelpful/json");
  const p = appleParseRss(raw("apple-rss.json.gz"), "324684580", "us")!;
  assert.equal(p.reviews.length, 50);
  assert.equal(p.hasNext, true);
  assert.deepEqual({ ...p.reviews[0], date: p.reviews[0].date!.slice(0, 10) }, {
    store: "appStore", appId: "324684580", reviewId: "14835023523", userName: "maebunni", userImage: null, rating: 1, title: "annoying",
    text: "too many ads , cant even enjoy music because of them.", date: "2026-11-26", appVersion: "9.2.2", thumbsUp: 0, replyText: null, replyDate: null,
    reviewUrl: "https://apps.apple.com/us/app/id324684580?see-all=reviews",
  });
  assert.deepEqual(appleParseRss(JSON.stringify({ feed: { author: {} } }), "1", "us"), { reviews: [], hasNext: false });
  const d = appleParseLookup(raw("apple-lookup.json.gz"), "324684580")!;
  assert.equal(d.title, "Spotify: Music and Podcasts");
  assert.ok(d.ratingCount! > 1000);
  assert.equal(appleParseLookup('{"resultCount":0,"results":[]}', "1"), null);
});

test("monitor keys and pruning", () => {
  assert.notEqual(monitorKey(["a"], "x"), monitorKey(["b"], "x"));
  const s = new SeenIds({ seen: { old: "2020-01-01T00:00:00Z", fresh: new Date().toISOString() }, lastRunAt: "", runs: 1 });
  assert.equal(s.has("old"), false);
  assert.equal(s.has("fresh"), true);
});
