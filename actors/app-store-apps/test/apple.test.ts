import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { chartUrl, lookupUrl, parseChart, parseRef, parseResults, searchUrl } from "../src/apple.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("links and ids", () => {
  assert.deepEqual(parseRef("https://apps.apple.com/us/app/spotify-music-and-podcasts/id324684580"), { kind: "app", id: "324684580" });
  assert.deepEqual(parseRef("id570060128"), { kind: "app", id: "570060128" });
  assert.deepEqual(parseRef("570060128"), { kind: "app", id: "570060128" });
  assert.deepEqual(parseRef("https://apps.apple.com/us/developer/meta-platforms-inc/id284882218"), { kind: "developer", id: "284882218" });
  assert.equal(parseRef("spotify"), null);
  assert.equal(searchUrl("budget planner", "GB", 500), "https://itunes.apple.com/search?term=budget%20planner&country=gb&entity=software&limit=200");
  assert.equal(chartUrl("top-grossing", "us", 6015, 50), "https://itunes.apple.com/us/rss/topgrossingapplications/limit=50/genre=6015/json");
  assert.equal(chartUrl("top-free", "de", 0, 100), "https://itunes.apple.com/de/rss/topfreeapplications/limit=100/json");
  assert.equal(lookupUrl(["1", "2"], "us"), "https://itunes.apple.com/lookup?id=1,2&country=us&entity=software");
});

test("search and lookup answers", () => {
  const s = parseResults(raw("search.json.gz"))!;
  assert.ok(s.length > 150);
  const a = s[0];
  assert.ok(a.appId && a.name && a.developer && a.url?.startsWith("https://apps.apple.com/"));
  assert.ok(a.rating != null && a.ratingCount != null && a.genre);
  const l = parseResults(raw("lookup.json.gz"))!;
  assert.deepEqual(l.map((x) => x.appId).sort(), ["324684580", "570060128"]);
  const sp = l.find((x) => x.appId === "324684580")!;
  assert.equal(sp.name, "Spotify: Music and Podcasts");
  assert.equal(sp.price, 0);
  assert.ok(sp.languages.length > 10 && sp.screenshots.length > 0 && sp.supportsIpad);
  const d = parseResults(raw("developer.json.gz"))!;
  assert.ok(d.length > 5 && d.every((x) => x.developer?.startsWith("Meta")), "the artist row is skipped");
  assert.equal(parseResults("nope"), null);
});

test("chart feed", () => {
  const c = parseChart(raw("chart-legacy.json.gz"))!;
  assert.equal(c.ids.length, 100);
  assert.ok(c.ids.every((id) => /^\d+$/.test(id)));
  assert.match(c.title ?? "", /Top Grossing/i);
});
