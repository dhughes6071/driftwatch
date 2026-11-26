import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TrendsClient, Blocked, exploreUrl, geoCode, guarded, parseGeo, parseRelated, parseSearchLine, parseTimeline, parseTrending, parseWidgets, timeRange, exploreLink } from "../src/trends.ts";

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

test("search lines and options", () => {
  assert.deepEqual(parseSearchLine(" air fryer , instant pot,air fryer "), ["air fryer", "instant pot"]);
  assert.throws(() => parseSearchLine("a,b,c,d,e,f"), /at most 5/);
  assert.equal(geoCode("US"), "US");
  assert.equal(geoCode("us-ca"), "US-CA");
  assert.equal(geoCode("Germany"), "DE");
  assert.equal(geoCode(""), "");
  assert.equal(geoCode("worldwide"), "");
  assert.throws(() => geoCode("Narnia"), /Unknown country/);
  assert.equal(timeRange(undefined, ""), "today 12-m");
  assert.equal(timeRange("now 7-d", ""), "now 7-d");
  assert.equal(timeRange("today 12-m", "2025-01-01 2025-06-30"), "2025-01-01 2025-06-30");
  assert.throws(() => timeRange("last week", ""), /Unknown time range/);
  assert.throws(() => timeRange("", "2025-06-30 2025-01-01"), /starts after/);
});

test("explore request and link", () => {
  const q = { terms: ["air fryer", "instant pot"], geo: "US", time: "today 3-m", category: 0, property: "" };
  const req = JSON.parse(decodeURIComponent(exploreUrl(q).split("req=")[1]));
  assert.deepEqual(req.comparisonItem[1], { keyword: "instant pot", geo: "US", time: "today 3-m" });
  assert.match(exploreLink(q), /q=air\+fryer%2Cinstant\+pot&date=today\+3-m&geo=US/);
});

test("widgets from a real single-term explore", () => {
  const w = parseWidgets(guarded(fx("explore-single.txt")), 1);
  assert.deepEqual(w.map((x) => [x.kind, x.termIndex]), [["TIMESERIES", null], ["GEO_MAP", null], ["RELATED_TOPICS", 0], ["RELATED_QUERIES", 0]]);
  assert.match(w[0].url, /widgetdata\/multiline\?.*token=/);
});

test("widgets from a real comparison explore", () => {
  const w = parseWidgets(guarded(fx("explore-compare.txt")), 2);
  assert.ok(w.some((x) => x.kind === "GEO_MAP" && x.termIndex === null));
  assert.deepEqual(w.filter((x) => x.kind === "RELATED_QUERIES").map((x) => x.termIndex), [0, 1]);
});

test("real timeline, regions and related queries parse", () => {
  const terms = ["air fryer", "instant pot"];
  const t = parseTimeline(guarded(fx("compare-TIMESERIES.txt")), terms);
  assert.ok(t.points.length > 50);
  assert.deepEqual(Object.keys(t.points[0].values), terms);
  assert.deepEqual(t.averages, { "air fryer": 60, "instant pot": 9 });
  const g = parseGeo(guarded(fx("compare-GEO_MAP.txt")), terms);
  assert.ok(g.length > 20);
  assert.ok(!g.some((r) => r.geoName === "Isle of Man"), "regions without data are dropped");
  assert.ok(Math.max(...Object.values(g[0].values)) >= Math.max(...Object.values(g[g.length - 1].values)));
  const r = parseRelated(guarded(fx("single-RELATED_QUERIES.txt")));
  assert.equal(r.top[0].query, "air fryer chicken");
  assert.equal(r.top[0].value, 100);
  assert.ok(r.rising.some((x) => x.label === "Breakout"));
  assert.deepEqual(parseRelated(guarded(fx("single-RELATED_TOPICS.txt"))), { top: [], rising: [] });
});

test("real trending-now feed parses", () => {
  const t = parseTrending(fx("trending-us.xml"));
  assert.ok(t.length >= 10);
  assert.equal(t[0].title, "charlie brown");
  assert.equal(t[0].approxTraffic, "200+");
  assert.equal(t[0].approxTrafficNumber, 200);
  assert.match(t[0].startedAt!, /^2026-11-26T/);
  assert.ok(t[0].news[0].url.startsWith("https://"));
  assert.match(t[0].news[0].title, /Charlie Brown/);
});

test("client takes the cookie from the first refusal, retries on the same IP, then switches IP when refused again", async () => {
  const sessions: string[] = [];
  const seen: string[] = [];
  let n = 0;
  const get = async (_url: string, _a: unknown, cookie: string) => {
    seen.push(cookie);
    n++;
    if (n === 1) return { status: 429, body: "", setCookie: ["NID=abc; path=/"] }; // new IP: cookie set, refused
    if (n === 2) return { status: 429, body: "", setCookie: [] }; // still refused: switch IP
    if (n === 3) return { status: 429, body: "", setCookie: ["NID=def; path=/"] };
    return { status: 200, body: ')]}\'\n{"ok":1}', setCookie: [] };
  };
  const c = new TrendsClient({ proxyUrl: async (s) => (sessions.push(s), "http://p:1"), sleep: async () => {}, minGapMs: 0 }, get as any);
  assert.deepEqual(guarded((await c.fetch("https://trends.google.com/x"))!), { ok: 1 });
  assert.deepEqual(seen, ["", "NID=abc", "", "NID=def"]);
  assert.equal(c.rotations, 1);
  assert.equal(new Set(sessions).size, 2);
  const dead = new TrendsClient({ sleep: async () => {}, minGapMs: 0, maxAttempts: 2 }, (async () => ({ status: 429, body: "", setCookie: [] })) as any);
  await assert.rejects(dead.fetch("https://trends.google.com/x"), Blocked);
  const nf = new TrendsClient({ sleep: async () => {}, minGapMs: 0 }, (async () => ({ status: 400, body: "", setCookie: [] })) as any);
  assert.equal(await nf.fetch("https://trends.google.com/y", true), null);
});

import { gunzipSync } from "node:zlib";
import { parseTrendingPage, volumeLabel, trendingPageUrl } from "../src/trends.ts";

test("full Trending Now list parses from the real page", () => {
  const html = gunzipSync(readFileSync(new URL("./fixtures/trending-page-US.html.gz", import.meta.url))).toString("utf8");
  const t = parseTrendingPage(html)!;
  assert.equal(t.length, 555);
  assert.equal(t[0].title, "grocery stores open on thanksgiving");
  assert.equal(t[0].searchVolume, 1_000_000);
  assert.equal(t[0].approxTraffic, "1M+");
  assert.equal(t[0].volumeGrowthPercent, 1000);
  assert.equal(t[0].active, true);
  assert.match(t[0].startedAt!, /^2026-11-2/);
  assert.ok(t[0].relatedSearches.includes("kroger thanksgiving hours"));
  assert.deepEqual(t[0].categories, ["Hobbies and Leisure"]);
  const nfl = t.find((x) => x.title === "nfl")!;
  assert.deepEqual(nfl.categories, ["Sports"]);
  assert.equal(parseTrendingPage("<html>none</html>"), null);
});

test("volume labels and page link", () => {
  assert.equal(volumeLabel(1_000_000), "1M+");
  assert.equal(volumeLabel(200_000), "200K+");
  assert.equal(volumeLabel(500), "500+");
  assert.equal(trendingPageUrl("GB", 48), "https://trends.google.com/trending?geo=GB&hours=48&hl=en-US");
});
