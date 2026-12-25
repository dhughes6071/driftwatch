import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { matches } from "../src/jobs/filters.ts";
import { loadManifest, pickDescriptions, rawTitle, searchIndex, shardTooOld, toRecord, type IndexRecord, type IndexRun } from "../src/jobs/index-source.ts";
import type { IndexJob, Manifest } from "../src/jobs/index/format.ts";
import { monitorKey } from "../src/jobs/monitor.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("copied files match the Career Site Jobs API", () => {
  for (const [ours, theirs] of [["index/format.ts", "format.ts"], ["index/search.ts", "search.ts"], ["resume.ts", "resume.ts"]]) {
    assert.equal(read(`../src/jobs/${ours}`), read(`../actors/career-jobs/src/${theirs}`), `${ours}: copy it over again`);
  }
});

const job = (n: number, over: Partial<IndexJob> = {}): IndexJob => ({
  id: `greenhouse:acme:${n}`, ats: "greenhouse", company: "acme", companyName: "Acme Inc", title: `Engineer ${n}`,
  location: "Austin, TX", additionalLocations: [], country: null, remote: false, remoteEligible: false, workplaceType: null,
  department: null, postedAt: "2026-12-20T10:00:00.000Z", firstSeenAt: "2026-12-20T12:00:00.000Z", url: "https://x", employmentType: null,
  d: n % 2 ? "a" : "b", ...over,
});

function setup(shards: IndexJob[][]) {
  const files = new Map<string, Uint8Array>();
  const all = shards.flat();
  shards.forEach((s, i) => files.set(`s${i}`, gzipSync(s.map((j) => JSON.stringify(j)).join("\n") + "\n")));
  for (const d of ["a", "b"]) files.set(d, gzipSync(JSON.stringify(Object.fromEntries(all.filter((j) => j.d === d).map((j) => [j.id, `text ${j.id}`])))));
  const manifest: Manifest = {
    version: 1, indexedAt: "2026-12-23T09:30:00.000Z", totalJobs: all.length, companies: 1, bySource: {}, desc: { a: "a", b: "b" },
    shards: shards.map((s, i) => ({ key: `s${i}`, url: `s${i}`, count: s.length, newest: s[0]!.postedAt, oldest: s.at(-1)!.postedAt, undated: s.filter((j) => !j.postedAt).length })),
  };
  const fetched: string[] = [];
  const fetcher = async (u: string) => {
    fetched.push(u);
    const f = files.get(u);
    if (!f) throw new Error(`HTTP 404 ${u}`);
    return f;
  };
  const got: IndexRecord[] = [];
  let taken = 0;
  const run = (max: number, over: Partial<IndexRun> = {}) =>
    searchIndex(manifest, {
      cutoff: null, platforms: [], includeDescription: true, late: () => false, stopped: () => taken >= max,
      accept: () => (taken++, true), deliver: async (r) => void got.push(...r), ...over,
    }, fetcher);
  return { manifest, fetched, got, run, fetcher };
}

test("stops at the limit, keeps newest-first order, and reads only the files it needs", async () => {
  const s = setup([[job(1), job(2), job(3)], [job(4)]]);
  await s.run(3);
  assert.deepEqual(s.got.map((r) => r.id.split(":")[2]), ["1", "2", "3"]);
  assert.ok(s.got.every((r) => r.description === `text ${r.id}`));
  assert.ok(!s.fetched.includes("s1"));
});

test("without descriptions, none are downloaded", async () => {
  const s = setup([[job(1), job(2)]]);
  await s.run(10, { includeDescription: false });
  assert.deepEqual(s.fetched, ["s0"]);
  assert.equal(s.got[0]!.description, undefined);
});

test("a shard with thousands of matches delivers each job once, with its description", async () => {
  const s = setup([Array.from({ length: 2_500 }, (_, i) => job(i, i === 7 ? { d: null } : {}))]);
  await s.run(5_000);
  assert.equal(new Set(s.got.map((r) => r.id)).size, 2_500);
  assert.equal(s.got.length, 2_500);
  assert.equal(s.got.filter((r) => r.description === `text ${r.id}`).length, 2_499);
});

test("out of time: jobs whose description was not read are left out, not sent empty", async () => {
  const s = setup([[job(1), job(2)]]);
  await s.run(10, { late: () => true });
  assert.equal(s.got.length, 0);
});

test("matches spread over shards read each description file once", async () => {
  const s = setup([[job(1)], [job(3)], [job(5)]]);
  await s.run(10);
  assert.deepEqual(s.got.map((r) => r.id.split(":")[2]), ["1", "3", "5"]);
  assert.equal(s.fetched.filter((f) => f === "a").length, 1);
});

test("the quick title check never hides a match", async () => {
  const titles = ["Data Scientist", 'The "Data Scientist" role', "Nurse", "Ingénieur Data Scientist", "C:\\Data Scientist"];
  const s = setup([titles.map((title, i) => job(i, { title }))]);
  await s.run(10, { titleMatches: (t) => t.toLowerCase().includes("data scientist") });
  assert.deepEqual(s.got.map((r) => r.title).sort(), titles.filter((t) => t !== "Nurse").sort());
  assert.equal(rawTitle(Buffer.from(JSON.stringify(job(1, { title: "Plain é" })))), "Plain é");
  assert.equal(rawTitle(Buffer.from(JSON.stringify(job(1, { title: 'Has "quotes"' })))), null);
});

test("descriptions are picked out exactly, whatever they contain", () => {
  const all: Record<string, string> = {
    a: 'He said "hi", then: {"b":"no"}', b: "ends in a backslash \\", c: '\\"', d: "", e: "línea\n新しい 🎉", f: "plain",
  };
  const file = gzipSync(JSON.stringify(all));
  assert.deepEqual(Object.fromEntries(pickDescriptions(file, new Set(Object.keys(all)))), all);
  assert.deepEqual([...pickDescriptions(file, new Set(["e", "missing"]))], [["e", all.e]]);
  // Spaced-out JSON is not how we write it, but still reads.
  assert.equal(pickDescriptions(Buffer.from(JSON.stringify(all, null, 2)), new Set(["b"])).get("b"), all.b);
});

test("out of time: a stuck download does not hold back the jobs that are ready", async () => {
  const s = setup([[job(1), job(2)]]);
  let late = false;
  setTimeout(() => (late = true), 100).unref();
  const got: string[] = [];
  let taken = 0;
  await searchIndex(s.manifest, {
    cutoff: null, platforms: [], includeDescription: true, late: () => late, stopped: () => taken >= 2,
    accept: () => (taken++, true), deliver: async (r) => void got.push(...r.map((x) => x.id)),
  }, (u) => (u === "b" ? new Promise(() => {}) : s.fetcher(u)));
  assert.deepEqual(got, ["greenhouse:acme:1"]);
});

test("platform filter", async () => {
  const s = setup([[job(1), job(2, { id: "workday:ms:2", ats: "workday" })]]);
  await s.run(10, { platforms: ["workday"] });
  assert.deepEqual(s.got.map((r) => r.id), ["workday:ms:2"]);
});

test("rows keep the shape live runs have always had", () => {
  const gh = toRecord(job(1), "x");
  assert.equal(gh.company, "acme");
  assert.equal(gh.companySlug, "acme");
  assert.equal(gh.salaryMin, null);
  const wd = toRecord(job(1, { ats: "workday", company: "ms", companyName: "Morgan Stanley", postedAt: "2026-12-20T00:00:00.000Z" }));
  assert.equal(wd.company, "Morgan Stanley");
  assert.equal(wd.companySlug, "ms");
  assert.equal(wd.postedAt, "2026-12-20");
});

test("date filter: a day-only date gets the rest of its day, and old shards are skipped only when safe", () => {
  const cutoff = Date.parse("2026-12-20T15:00:00Z");
  const f = { remoteOnly: false, titleKeywords: [], locationKeywords: [], cutoff };
  const base = { title: "x", location: null, remote: false, remoteEligible: false };
  assert.ok(matches({ ...base, postedAt: "2026-12-20" }, f));
  assert.ok(!matches({ ...base, postedAt: "2026-12-18" }, f));
  const shard = { key: "", url: "", count: 1, oldest: null, undated: 0 };
  assert.ok(!shardTooOld({ ...shard, newest: "2026-12-20T00:00:00.000Z" }, cutoff));
  assert.ok(shardTooOld({ ...shard, newest: "2026-12-10T00:00:00.000Z" }, cutoff));
  assert.ok(!shardTooOld({ ...shard, newest: "2026-12-10T00:00:00.000Z", undated: 1 }, cutoff));
});

test("a missing or stale index is reported as unavailable", async () => {
  const s = setup([[job(1)]]);
  const f = async () => new TextEncoder().encode(JSON.stringify(s.manifest));
  await assert.rejects(loadManifest(undefined), /not configured/);
  assert.equal((await loadManifest("m", f, Date.parse("2026-12-24T09:30:00Z"))).totalJobs, 1);
  await assert.rejects(loadManifest("m", f, Date.parse("2026-12-27T09:30:00Z")), /96 hours old/);
});

test("existing schedules keep their history key; the new filters start a new one", () => {
  const base = { companies: [], useCuratedList: true, titleKeywords: ["engineer"], locationKeywords: [], remoteOnly: false };
  assert.equal(monitorKey(base, undefined), monitorKey({ ...base, platforms: [], liveScan: false, maxJobsPerCompany: undefined }, undefined));
  assert.notEqual(monitorKey(base, undefined), monitorKey({ ...base, platforms: ["workday"] }, undefined));
  assert.notEqual(monitorKey(base, undefined), monitorKey({ ...base, liveScan: true }, undefined));
});
