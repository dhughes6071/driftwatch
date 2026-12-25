/**
 * Broad searches (no companies named) read the daily index of 1.7M jobs that
 * the Career Site Jobs API uses, instead of downloading 3,584 boards live.
 *
 * index/format.ts and index/search.ts are copies of actors/career-jobs/src/
 * (test/jobs-index.test.ts keeps them identical). This file walks the shards
 * newest first and hands each job to the caller in this Actor's own shape, so
 * a row looks the same wherever it came from. Ids are the same in both
 * ("greenhouse:stripe:123"), so "only new" histories recognise delivered jobs.
 */
import type { IndexJob, Manifest, ShardRef, Source } from "./index/format.ts";
import { gunzipSync } from "node:zlib";
import { httpFetcher, unzipText, type Fetcher } from "./index/search.ts";
import type { PayFields } from "./pay.ts";

export type { Manifest } from "./index/format.ts";

/** An index older than this is treated as unavailable: too many of its roles will have closed. */
export const MAX_INDEX_AGE_HOURS = 72;

/** Up to this many matches are held and delivered in posting order; above it, as their descriptions arrive, to bound memory. */
const ORDERED_LIMIT = 2_000;
/** Description files read at once (about 16 MB of text each). */
const DESC_CONCURRENCY = 4;
/** Shards (about 3 MB each) downloaded at once while an earlier one is searched. */
const SHARDS_AHEAD = 4;

/** An index job in this Actor's output shape. */
export type IndexRecord = {
  id: string;
  ats: Source;
  company: string;
  companySlug: string;
  companyName: string;
  title: string;
  location: string | null;
  additionalLocations: string[];
  country: string | null;
  remote: boolean;
  remoteEligible: boolean;
  workplaceType: string | null;
  department: string | null;
  postedAt: string | null;
  url: string;
  description: string | undefined;
  employmentType: string | null;
} & PayFields;

export async function loadManifest(url: string | undefined, fetcher: Fetcher = httpFetcher, now = Date.now()): Promise<Manifest> {
  if (!url) throw new Error("the index link is not configured");
  const m = JSON.parse(unzipText(await fetcher(url))) as Manifest;
  const age = (now - Date.parse(m.indexedAt)) / 3_600_000;
  if (!(age <= MAX_INDEX_AGE_HOURS)) throw new Error(`the index is ${Math.round(age)} hours old`);
  return m;
}

/** Workday and others publish a day, stored as midnight; shown as a plain date, as the live Workday jobs are. */
const plainDate = (iso: string | null) => (iso?.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso);

export function toRecord(j: IndexJob, description?: string): IndexRecord {
  // Greenhouse, Lever and Ashby rows have always carried the board's id in `company`; Workday rows the name.
  const slugAsName = j.ats === "greenhouse" || j.ats === "lever" || j.ats === "ashby";
  return {
    id: j.id,
    ats: j.ats,
    company: slugAsName ? j.company : j.companyName,
    companySlug: j.company,
    companyName: j.companyName,
    title: j.title,
    location: j.location,
    additionalLocations: j.additionalLocations,
    country: j.country,
    remote: j.remote,
    remoteEligible: j.remoteEligible,
    workplaceType: j.workplaceType,
    department: j.department,
    postedAt: plainDate(j.postedAt),
    url: j.url,
    description,
    employmentType: j.employmentType,
    salaryMin: j.salaryMin ?? null,
    salaryMax: j.salaryMax ?? null,
    salaryCurrency: j.salaryCurrency ?? null,
    salaryPeriod: j.salaryPeriod ?? null,
    salaryAnnualMin: j.salaryAnnualMin ?? null,
    salaryAnnualMax: j.salaryAnnualMax ?? null,
    salaryText: j.salaryText ?? null,
    salarySource: j.salarySource ?? null,
  };
}

/** True when nothing in the shard can be recent enough. Undated jobs may be, so a shard holding any is always read. */
export function shardTooOld(s: ShardRef, cutoff: number | null): boolean {
  return cutoff !== null && s.undated === 0 && !!s.newest && Date.parse(s.newest) < cutoff - 86_400_000;
}

export interface IndexRun {
  /** Oldest posting date wanted (ms), or null. */
  cutoff: number | null;
  /** Platforms wanted; empty means all. */
  platforms: string[];
  includeDescription: boolean;
  /** Title test on its own, so most rows are ruled out without parsing them. `accept` still decides. */
  titleMatches?: (title: string) => boolean;
  /** Small-memory run: read fewer files at once. */
  lowMemory?: boolean;
  /** No more jobs wanted, or no time left to look for more. */
  stopped: () => boolean;
  /** Out of time or budget: stop downloading and deliver what is ready. */
  late: () => boolean;
  /** Applies the run's filters. True when the job is taken (and counted). `firstSeenAt`: when the index first saw it. */
  accept: (job: IndexRecord, firstSeenAt: string) => boolean;
  deliver: (records: IndexRecord[]) => Promise<void>;
  onShard?: (read: number, total: number) => void;
}

type Taken = Array<{ record: IndexRecord; chunk: string | null }>;

export async function searchIndex(manifest: Manifest, run: IndexRun, fetcher: Fetcher = httpFetcher): Promise<{ shardsRead: number }> {
  const platforms = new Set(run.platforms);
  const shards = manifest.shards.filter((s) => s.count > 0 && !shardTooOld(s, run.cutoff));
  // Most searches are full after one or two shards, so downloading ahead starts only once the first was not enough.
  const downloads = new Map<number, Promise<Uint8Array>>();
  const download = (i: number) => {
    if (i >= shards.length || downloads.has(i)) return;
    const d = fetcher(shards[i]!.url);
    d.catch(() => {}); // reported where it is awaited below
    downloads.set(i, d);
  };

  let shardsRead = 0;
  /**
   * Matches waiting for their descriptions. A rare search finds one or two per
   * shard, often in the same few description files (4 MB each), so files are
   * read once at the end rather than again for every shard.
   */
  let taken: Taken = [];
  for (let i = 0; i < shards.length && !run.stopped(); i++) {
    for (let k = i; k < i + (i === 0 ? 1 : run.lowMemory ? 2 : SHARDS_AHEAD); k++) download(k);
    const bytes = unzip(await downloads.get(i)!);
    downloads.delete(i);
    shardsRead++;
    for (const line of lines(bytes)) {
      if (run.stopped()) break;
      if (run.titleMatches) {
        const title = rawTitle(line);
        if (title !== null && !run.titleMatches(title)) continue;
      }
      const j = JSON.parse(line.toString("utf8")) as IndexJob;
      if (platforms.size && !platforms.has(j.ats)) continue;
      const record = toRecord(j, run.includeDescription ? "" : undefined);
      if (run.accept(record, j.firstSeenAt)) taken.push({ record, chunk: j.d });
    }
    run.onShard?.(shardsRead, shards.length);
    if (!run.includeDescription || taken.length > ORDERED_LIMIT) {
      await deliverTaken(manifest, taken, run, fetcher);
      taken = [];
    }
  }
  await deliverTaken(manifest, taken, run, fetcher);
  return { shardsRead };
}

/*
 * Files are searched as bytes, and only the rows and descriptions wanted become
 * strings. Turning whole files into text (30 MB a shard, 16 MB of descriptions)
 * ran out of memory on 512 MB runs (23 Dec 2026).
 */

/** The file's bytes, whether or not an HTTP layer already unzipped it. */
function unzip(bytes: Uint8Array): Buffer {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return b.length > 2 && b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b;
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const TITLE = Buffer.from('"title":"');
const AFTER_TITLE = Buffer.from('","location":');

/** The title as it stands in a row's JSON, or null when it has escapes and only parsing can read it. */
export function rawTitle(line: Buffer): string | null {
  const from = line.indexOf(TITLE);
  if (from < 0) return null;
  const to = line.indexOf(AFTER_TITLE, from);
  if (to < 0) return null;
  const title = line.subarray(from + TITLE.length, to);
  return title.includes(BACKSLASH) ? null : title.toString("utf8");
}

/** Lines one at a time, as views into the file. */
function* lines(bytes: Buffer) {
  for (let from = 0; from < bytes.length; ) {
    const nl = bytes.indexOf(0x0a, from);
    const to = nl < 0 ? bytes.length : nl;
    if (to > from) yield bytes.subarray(from, to);
    from = to + 1;
  }
}

/** Where the JSON string opening at `from` closes. */
function closingQuote(b: Buffer, from: number): number {
  for (let q = b.indexOf(QUOTE, from + 1); q >= 0; q = b.indexOf(QUOTE, q + 1)) {
    let slashes = 0;
    while (b[q - 1 - slashes] === BACKSLASH) slashes++;
    if (slashes % 2 === 0) return q;
  }
  return -1;
}

/** The wanted entries of a { jobId: description } file, read in one pass without parsing the rest. */
export function pickDescriptions(bytes: Uint8Array, wanted: Set<string>): Map<string, string> {
  const b = unzip(bytes);
  const out = new Map<string, string>();
  const text = (from: number, to: number) => JSON.parse(b.toString("utf8", from, to + 1)) as string;
  let at = 1; // past "{"
  while (out.size < wanted.size && b[at] === QUOTE) {
    const keyEnd = closingQuote(b, at);
    if (keyEnd < 0 || b[keyEnd + 1] !== 0x3a || b[keyEnd + 2] !== QUOTE) break;
    const valueEnd = closingQuote(b, keyEnd + 2);
    if (valueEnd < 0) break;
    const id = text(at, keyEnd);
    if (wanted.has(id)) out.set(id, text(keyEnd + 2, valueEnd));
    at = valueEnd + 2; // past the closing quote and the comma
  }
  // Ended before the end of the file without everything wanted: not the layout expected, so parse it all.
  if (out.size < wanted.size && at < b.length) {
    const all = JSON.parse(b.toString("utf8")) as Record<string, string>;
    for (const id of wanted) if (all[id]) out.set(id, all[id]);
  }
  return out;
}

async function deliverTaken(
  manifest: Manifest,
  taken: Taken,
  run: IndexRun,
  fetcher: Fetcher,
) {
  if (!taken.length) return;
  if (!run.includeDescription) return run.deliver(taken.map((t) => t.record));

  const ordered = taken.length <= ORDERED_LIMIT;
  const byChunk = new Map<string, IndexRecord[]>();
  const without: IndexRecord[] = [];
  for (const { record, chunk } of taken) {
    if (!chunk || !manifest.desc[chunk]) without.push(record);
    else if (byChunk.has(chunk)) byChunk.get(chunk)!.push(record);
    else byChunk.set(chunk, [record]);
  }
  // Out of order, nothing may keep a delivered row alive, or a big shard's descriptions pile up in memory.
  const order = ordered ? taken.map((t) => t.record) : [];
  taken.length = 0;
  const ready = new Set(without);
  const queue = [...byChunk];
  byChunk.clear();
  const reading = Promise.all(
    Array.from({ length: Math.min(run.lowMemory ? 1 : DESC_CONCURRENCY, queue.length) }, async () => {
      while (queue.length && !run.late()) {
        const [chunk, records] = queue.shift()!;
        const found = pickDescriptions(await fetcher(manifest.desc[chunk]!), new Set(records.map((r) => r.id)));
        for (const r of records) r.description = found.get(r.id) ?? "";
        if (ordered) for (const r of records) ready.add(r);
        else await run.deliver(records);
      }
    }),
  );
  // Out of time, a download still under way must not hold back the rows that are ready.
  let timer: NodeJS.Timeout | undefined;
  const outOfTime = new Promise<void>((res) => {
    timer = setInterval(() => run.late() && res(), 200);
  });
  try {
    await Promise.race([reading, outOfTime]);
  } finally {
    clearInterval(timer);
  }
  reading.catch(() => {}); // left behind when out of time
  // Out of time: rows whose description was not read are left out (and not charged) rather than sent half-empty.
  await run.deliver(ordered ? order.filter((r) => ready.has(r)) : without);
}
