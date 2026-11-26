import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GatClient, Blocked, creativesRequest, parseCreativePage, parseDetails, parseSuggestions, regionId, regionCode } from "../src/gat.ts";
import { classify, dateWindow } from "../src/input.ts";

const fx = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));

test("queries are classified", () => {
  assert.deepEqual(classify("nike.com"), { kind: "domain", domain: "nike.com", query: "nike.com" });
  assert.equal(classify("https://www.Nike.com/us/shoes")?.kind, "domain");
  assert.equal((classify("https://www.nike.com/us") as any).domain, "nike.com");
  assert.deepEqual(classify("AR16735076323512287233"), { kind: "advertiser", advertiserId: "AR16735076323512287233", query: "AR16735076323512287233" });
  assert.equal(classify("https://adstransparency.google.com/advertiser/AR16735076323512287233?region=US")?.kind, "advertiser");
  const c = classify("https://adstransparency.google.com/advertiser/AR16735076323512287233/creative/CR03688054504013430785?region=US") as any;
  assert.equal(c.kind, "creative");
  assert.equal(c.creativeId, "CR03688054504013430785");
  assert.equal((classify("https://adstransparency.google.com/?region=US&domain=hellofresh.com") as any).domain, "hellofresh.com");
  assert.deepEqual(classify("Hello Fresh"), { kind: "name", name: "Hello Fresh", query: "Hello Fresh" });
  assert.equal(classify("  "), null);
});

test("regions accept codes, names and 'anywhere'", () => {
  assert.equal(regionId("US"), 2840);
  assert.equal(regionId("germany"), 2276);
  assert.equal(regionId("UK"), 2826);
  assert.equal(regionId(""), null);
  assert.equal(regionId("anywhere"), null);
  assert.equal(regionCode(2840), "US");
  assert.throws(() => regionId("Atlantis"), /Unknown region/);
});

test("date window fills the missing end and refuses bad dates", () => {
  const today = new Date("2026-11-26T12:00:00Z");
  assert.deepEqual(dateWindow("", "", today), { from: null, to: null });
  assert.deepEqual(dateWindow("2026-10-01", "", today), { from: 20261001, to: 20261126 });
  assert.equal(dateWindow("", "2026-06-30", today).from, 20251126);
  assert.throws(() => dateWindow("10/01/2026", "", today), /year-month-day/);
  assert.throws(() => dateWindow("2026-10-05", "2026-10-01", today), /after/);
});

test("creatives request carries every filter", () => {
  const r = creativesRequest({ advertiserIds: ["AR1"], region: 2276, platform: 5, format: 3, from: 20260101, to: 20260201 }, 40, "tok");
  assert.deepEqual(r, { "2": 40, "3": { "8": [2276], "12": { "1": "", "2": true }, "13": { "1": ["AR1"] }, "14": [5], "4": 3, "6": 20260101, "7": 20260201 }, "4": "tok", "7": { "1": 1, "2": 0, "3": 2276 } });
  const d = creativesRequest({ domain: "nike.com" }, 10);
  assert.deepEqual(d["3"], { "12": { "1": "nike.com", "2": true } });
});

test("a page of real creatives parses", () => {
  const p = parseCreativePage(fx("creatives.json"), "US");
  assert.equal(p.ads.length, 3);
  assert.ok(p.nextPageToken);
  assert.equal(p.totalMin, 30000);
  const a = p.ads[0];
  assert.match(a.advertiserId, /^AR\d+$/);
  assert.match(a.creativeId, /^CR\d+$/);
  assert.ok(["TEXT", "IMAGE", "VIDEO"].includes(a.format!));
  assert.match(a.lastShown!, /^20\d\d-/);
  assert.match(a.adUrl, /creative\/CR\d+\?region=US$/);
  const dom = parseCreativePage(fx("creatives-domain.json"), null);
  assert.ok(dom.ads.some((x) => x.imageUrl?.startsWith("https://tpc.googlesyndication.com/")));
  assert.equal(dom.ads[0].domain, "nike.com");
});

test("real ad details parse", () => {
  const d = parseDetails(fx("details.json"));
  assert.equal(d.variationCount, 5);
  assert.equal(d.paidBy, "INITIATIVE MEDIA B.V.");
  assert.equal(d.shownIn[0].countryId, 2710);
  assert.equal(d.shownIn[0].country, "ZA");
  assert.equal(d.shownIn[0].lastShownDate, "2026-11-26");
});

test("suggestions parse", () => {
  const s = parseSuggestions({ "1": [{ "1": { "1": "Nike, Inc.", "2": "AR16735076323512287233", "3": "US", "4": { "2": { "1": "10000", "2": "20000" } }, "5": true } }, { "2": { "1": "nike.com" } }] });
  assert.deepEqual(s, [{ advertiserId: "AR16735076323512287233", advertiserName: "Nike, Inc.", advertiserCountry: "US", adCountMin: 10000, adCountMax: 20000, verified: true }]);
});

test("client switches IP after Google's sorry page, then succeeds", async () => {
  const calls: string[] = [];
  let n = 0;
  const post = async () => (++n === 1 ? { status: 302, location: "https://www.google.com/sorry/index?x", body: "" } : { status: 200, body: '{"1":[]}' });
  const c = new GatClient({ proxyUrl: async (s) => (calls.push(s), "http://proxy:8000"), sleep: async () => {}, minGapMs: 0 }, post as any);
  assert.deepEqual(await c.rpc("SearchService/SearchCreatives", {}), { "1": [] });
  assert.equal(c.rotations, 1);
  assert.equal(new Set(calls).size, 2, "a new proxy session after the block");
});

test("client gives up with Blocked after the attempt limit, and fails fast on 400", async () => {
  const blocked = new GatClient({ sleep: async () => {}, minGapMs: 0, maxAttempts: 3 }, (async () => ({ status: 429, body: "" })) as any);
  await assert.rejects(blocked.rpc("x", {}), Blocked);
  let calls = 0;
  const bad = new GatClient({ sleep: async () => {}, minGapMs: 0 }, (async () => (calls++, { status: 400, body: "" })) as any);
  await assert.rejects(bad.rpc("x", {}), /HTTP 400/);
  assert.equal(calls, 1);
});
