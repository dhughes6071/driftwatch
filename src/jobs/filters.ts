/** The filters every job goes through, whether it came from a live job board or from the index. */
import type { Job } from "./ats.ts";
import type { PayFields } from "./pay.ts";
import type { WorkdayJob } from "./workday-source.ts";

export interface JobFilters {
  remoteOnly: boolean;
  titleKeywords: string[];
  locationKeywords: string[];
  /** Oldest posting date wanted (ms), or null. */
  cutoff: number | null;
}

/** What the filters look at. */
export type Filterable = Pick<Job, "title" | "location" | "remote" | "remoteEligible" | "postedAt"> & Partial<Pick<WorkdayJob, "additionalLocations">>;

export function matches(job: Filterable, f: JobFilters): boolean {
  // Accept either signal: `remote` is location-derived and precise,
  // `remoteEligible` is the company's own flag and broader. Both ship in the
  // record so a caller can tighten this themselves.
  if (f.remoteOnly && !job.remote && !job.remoteEligible) return false;

  // Titles use the same rule as locations: keywords of 3 characters or fewer
  // ("RN", "QA", "PM") match whole words only -- as substrings "RN" matched
  // "External" and "Vernon" (found 7 Oct 2026).
  if (f.titleKeywords.length && !matcherFor(f.titleKeywords)(job.title)) return false;

  if (f.locationKeywords.length) {
    // Workday jobs can list several locations; any of them counts.
    if (!matcherFor(f.locationKeywords)([job.location ?? "", ...(job.additionalLocations ?? [])].join(" | "))) return false;
  }

  if (f.cutoff && job.postedAt) {
    const ts = Date.parse(job.postedAt);
    // Keep undated roles rather than silently dropping them. A date with no time
    // (Workday's) gets a day's grace, or a role posted on the cutoff day is dropped.
    const grace = /^\d{4}-\d{2}-\d{2}$/.test(job.postedAt) ? 86_400_000 : 0;
    if (Number.isFinite(ts) && ts < f.cutoff - grace) return false;
  }

  return true;
}

export function payMatches(pay: PayFields, minAnnual: number | undefined, currencies: Set<string>): boolean {
  if (pay.salaryAnnualMax == null) return false;
  if (minAnnual && pay.salaryAnnualMax < minAnnual) return false;
  if (currencies.size && !currencies.has(pay.salaryCurrency ?? "")) return false;
  return true;
}

/** Matchers are built once per keyword list: an index search tests up to 1.7M jobs. */
const matchers = new WeakMap<string[], (text: string) => boolean>();
function matcherFor(keywords: string[]) {
  let m = matchers.get(keywords);
  if (!m) matchers.set(keywords, (m = locationMatcher(keywords)));
  return m;
}

/**
 * Location keyword test. Short keywords (state/country codes like "NY", "TX",
 * "UK") must match as whole words: as substrings, "NY" matches "Germany" and
 * "Albany", "CA" matches "Jamaica". Longer keywords match anywhere.
 */
export function locationMatcher(keywords: string[]): (text: string) => boolean {
  const tests = keywords
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .map((k) => {
      if (k.length > 3) return (t: string) => t.includes(k);
      const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`);
      return (t: string) => re.test(t);
    });
  return (text) => {
    const t = text.toLowerCase();
    return tests.some((f) => f(t));
  };
}
