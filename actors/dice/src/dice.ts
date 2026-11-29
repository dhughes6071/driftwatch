/**
 * Dice.com parsing. Search and job pages are Next.js pages whose data sits in
 * the React Server Components payload (self.__next_f.push chunks); job pages
 * also carry a schema.org JobPosting. Pure functions, tested on saved pages.
 */

export const DICE = "https://www.dice.com";

export const POSTED: Record<string, string> = { "1": "ONE", "3": "THREE", "7": "SEVEN" };
export const EMPLOYMENT: Record<string, string> = { fulltime: "FULLTIME", parttime: "PARTTIME", contract: "CONTRACTS", thirdparty: "THIRD_PARTY" };
export const WORKPLACE: Record<string, string> = { remote: "Remote", onsite: "On-Site", hybrid: "Hybrid" };
export const EMPLOYER: Record<string, string> = { direct: "Direct Hire", recruiter: "Recruiter" };

export interface Search {
  keywords?: string;
  location?: string;
  radius?: number;
  postedWithinDays?: string;
  employmentTypes?: string[];
  workplaceTypes?: string[];
  employerTypes?: string[];
  easyApply?: boolean;
  url?: string;
}

export function searchUrl(s: Search, page = 1): string {
  const u = s.url ? new URL(s.url) : new URL(`${DICE}/jobs`);
  if (!s.url) {
    if (s.keywords) u.searchParams.set("q", s.keywords);
    if (s.location) u.searchParams.set("location", s.location);
    if (s.location && s.radius) {
      u.searchParams.set("radius", String(s.radius));
      u.searchParams.set("radiusUnit", "mi");
    }
    if (s.postedWithinDays && POSTED[s.postedWithinDays]) u.searchParams.set("filters.postedDate", POSTED[s.postedWithinDays]);
    const multi = (key: string, list: string[] | undefined, map: Record<string, string>) => {
      const v = (list ?? []).map((x) => map[x] ?? x).filter(Boolean);
      if (v.length) u.searchParams.set(key, v.join("|"));
    };
    multi("filters.employmentType", s.employmentTypes, EMPLOYMENT);
    multi("filters.workplaceTypes", s.workplaceTypes, WORKPLACE);
    multi("filters.employerType", s.employerTypes, EMPLOYER);
    if (s.easyApply) u.searchParams.set("filters.easyApply", "true");
  }
  if (page > 1) u.searchParams.set("page", String(page));
  else u.searchParams.delete("page");
  return u.toString();
}

export function isDiceSearchLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    return /(^|\.)dice\.com$/.test(u.hostname) && u.pathname.replace(/\/$/, "") === "/jobs";
  } catch {
    return false;
  }
}

export const jobGuid = (raw: string) => raw.match(/job-detail\/([0-9a-f-]{36})/i)?.[1] ?? null;

/** The page's RSC payload as one string. */
export function payload(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      out += JSON.parse(`"${m[1]}"`);
    } catch {
      /* skip */
    }
  }
  return out;
}

/** Parse the JSON object or array that starts at `start` (string-aware bracket matching). */
export function jsonAt(s: string, start: number): any {
  const open = s[start];
  if (open !== "{" && open !== "[") return null;
  let depth = 0, inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      if (--depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export interface Job {
  jobId: string;
  url: string;
  title: string | null;
  company: string | null;
  companyLogo: string | null;
  companyProfileUrl: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  employmentType: string | null;
  employerType: string | null;
  workplaceTypes: string[];
  isRemote: boolean;
  easyApply: boolean;
  salary: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryPeriod: "year" | "hour" | null;
  postedAt: string | null;
  updatedAt: string | null;
  summary: string | null;
  legacyId: string | null;
}

/** Dice salaries are free text: "USD 77,600.00 - 176,000.00 per year", "$$80 - $90", "70,000 - 80,000", "Up to $100,000", "Depends on Experience". */
export function parseSalary(raw: string | null | undefined): { salary: string | null; salaryMin: number | null; salaryMax: number | null; salaryPeriod: "year" | "hour" | null } {
  const text = raw ? raw.replace(/\$\$/g, "$").trim() : "";
  if (!text || /^(DOE|\$DOE)$/i.test(text)) return { salary: text ? "Depends on experience" : null, salaryMin: null, salaryMax: null, salaryPeriod: null };
  const nums = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k)?/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1)).filter((n) => n > 0);
  if (!nums.length) return { salary: text, salaryMin: null, salaryMax: null, salaryPeriod: null };
  const upTo = /^up to/i.test(text);
  const min = upTo ? null : nums[0], max = nums.length > 1 ? nums[1] : upTo ? nums[0] : nums[0];
  const top = max ?? min!;
  const period = /hour|hr\b|\/h\b/i.test(text) ? "hour" : /year|annum|annual|yr\b/i.test(text) ? "year" : top < 500 ? "hour" : top >= 10_000 ? "year" : null;
  return { salary: text, salaryMin: min, salaryMax: max, salaryPeriod: period };
}

function toJob(j: any): Job {
  const loc = j.jobLocation ?? {};
  return {
    jobId: j.guid,
    url: j.detailsPageUrl ?? `${DICE}/job-detail/${j.guid}`,
    title: j.title ?? null,
    company: j.companyName ?? null,
    companyLogo: j.companyLogoUrl ?? null,
    companyProfileUrl: j.companyProfileId ? `${DICE}/company-profile/${j.companyProfileId}` : null,
    location: loc.displayName ?? null,
    city: loc.city ?? null,
    state: loc.region ?? loc.state ?? null,
    country: loc.country ?? null,
    employmentType: j.employmentType ?? null,
    employerType: j.employerType ?? null,
    workplaceTypes: j.workplaceTypes ?? [],
    isRemote: !!j.isRemote,
    easyApply: !!j.easyApply,
    ...parseSalary(j.salary),
    postedAt: j.postedDate ?? null,
    updatedAt: j.modifiedDate ?? null,
    summary: j.summary ?? null,
    legacyId: j.id ?? null,
  };
}

export function parseSearch(html: string): { jobs: Job[]; pageCount: number | null; total: number | null } | null {
  const p = payload(html);
  const i = p.indexOf('"jobList":');
  const list = i >= 0 ? jsonAt(p, i + '"jobList":'.length) : null;
  const m = p.match(/"pageCount":(\d+),"totalResults":(\d+)/);
  if (!list?.data && !m) return null;
  return { jobs: (list?.data ?? []).filter((j: any) => j?.guid).map(toJob), pageCount: m ? Number(m[1]) : null, total: m ? Number(m[2]) : null };
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", bull: "•", middot: "·", trade: "™", reg: "®", copy: "©", eacute: "é", egrave: "è", uuml: "ü", ouml: "ö", auml: "ä", ntilde: "ñ" };

/** HTML -> readable text. */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const t = html
    .replace(/<li[^>]*>\s*/gi, "- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h\d|ul|ol)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t || null;
}

export function parseJob(html: string) {
  const ldRaw = html.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  let ld: any = null;
  try {
    ld = ldRaw ? JSON.parse(ldRaw) : null;
  } catch {
    /* none */
  }
  if (ld?.["@type"] !== "JobPosting") return null;
  const p = payload(html);
  const si = p.indexOf('"skills":[');
  const skills: string[] = si >= 0 ? jsonAt(p, si + '"skills":'.length) ?? [] : [];
  const addr = ld.jobLocation?.address ?? {};
  return {
    jobId: ld.identifier?.value ?? null,
    title: ld.title ?? null,
    description: htmlToText(ld.description),
    descriptionHtml: ld.description ?? null,
    skills,
    validThrough: ld.validThrough ?? null,
    postalCode: addr.postalCode ?? null,
    employmentTypeSchema: Array.isArray(ld.employmentType) ? ld.employmentType.join(", ") : ld.employmentType ?? null,
    salaryCurrency: ld.baseSalary?.currency ?? null,
  };
}

/** Bot walls. Retried on another IP, never solved. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || (body.length < 20_000 && /captcha|Access Denied|Just a moment/i.test(body));
