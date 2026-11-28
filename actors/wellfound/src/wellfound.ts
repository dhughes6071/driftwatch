/**
 * Wellfound (formerly AngelList Talent) parsing. Search pages (by role,
 * location, or remote) and company job pages carry Apollo GraphQL state in
 * __NEXT_DATA__; these pure functions turn it into job rows.
 */

export const WELLFOUND = "https://wellfound.com";

export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The search page for a role and/or location ("remote" means remote jobs). */
export function searchUrl(role: string | undefined, location: string | undefined, page = 1): string {
  const r = role ? slug(role) : "";
  const l = location ? slug(location) : "";
  let path: string;
  if (r && (l === "remote" || l === "anywhere")) path = `/role/r/${r}`;
  else if (r && l) path = `/role/l/${r}/${l}`;
  else if (r) path = `/role/${r}`;
  else if (l === "remote") path = `/remote`;
  else if (l) path = `/location/${l}`;
  else throw new Error("A role or a location is needed");
  return `${WELLFOUND}${path}${page > 1 ? `?page=${page}` : ""}`;
}

export type Target = { type: "search"; url: string } | { type: "company"; slug: string; url: string };

export function classifyUrl(raw: string): Target | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  if (!/(^|\.)(wellfound|angel)\.co(m)?$/i.test(u.hostname)) return null;
  const company = u.pathname.match(/^\/company\/([^/]+)/)?.[1];
  if (company) return { type: "company", slug: company, url: `${WELLFOUND}/company/${company}/jobs` };
  if (/^\/(role|location|remote|jobs)(\/|$)/.test(u.pathname)) {
    u.searchParams.delete("page");
    const q = u.searchParams.toString();
    return { type: "search", url: `${WELLFOUND}${u.pathname.replace(/\/$/, "")}${q ? `?${q}` : ""}` };
  }
  return null;
}

export const withPage = (url: string, page: number) => {
  const u = new URL(url);
  if (page > 1) u.searchParams.set("page", String(page));
  else u.searchParams.delete("page");
  return u.toString();
};

function apollo(html: string): Record<string, any> | null {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const nd = JSON.parse(m[1]);
    const a = nd?.props?.pageProps?.apolloState;
    return a?.data ?? a ?? null;
  } catch {
    return null;
  }
}

/** Company pages give a short HTML snippet; search pages give Markdown. Make both plain text-ish. */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const t = html
    .replace(/<li[^>]*>\s*/gi, "- ")
    .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/[ \t]+\n/g, "\n").replace(/\n\s*\n- /g, "\n- ").replace(/\n{3,}/g, "\n\n")
    .trim();
  return t || null;
}

const deref = (ap: Record<string, any>, v: any) => (v && typeof v === "object" && v.__ref ? ap[v.__ref] : v);

/** "$330k – $410k • 0.25% – 0.7%" -> salary and equity parts. */
export function parseCompensation(raw: string | null | undefined) {
  const out = { salaryText: null as string | null, salaryMin: null as number | null, salaryMax: null as number | null, salaryCurrency: null as string | null, equityText: null as string | null, equityMin: null as number | null, equityMax: null as number | null };
  if (!raw) return out;
  for (const part of raw.split("•").map((p) => p.trim()).filter(Boolean)) {
    if (/equity/i.test(part) || (/%/.test(part) && !/\d\s*[kK]\b/.test(part))) {
      out.equityText = part;
      const n = [...part.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
      out.equityMin = n[0] ?? null;
      out.equityMax = n[1] ?? n[0] ?? null;
      continue;
    }
    out.salaryText = part;
    out.salaryCurrency = part.match(/(CA\$|A\$|S\$|US\$|\$|€|£|₹|¥|CHF|SEK|PLN)/)?.[1] ?? null;
    const n = [...part.matchAll(/(\d+(?:[.,]\d+)?)\s*([kKmM])?/g)].map((m) => {
      const v = Number(m[1].replace(",", "."));
      return m[2] ? v * (/k/i.test(m[2]) ? 1000 : 1_000_000) : v;
    });
    out.salaryMin = n[0] ?? null;
    out.salaryMax = n[1] ?? n[0] ?? null;
  }
  return out;
}

const SIZE: Record<string, string> = { SIZE_1_10: "1-10", SIZE_11_50: "11-50", SIZE_51_200: "51-200", SIZE_201_500: "201-500", SIZE_501_1000: "501-1000", SIZE_1001_5000: "1001-5000", SIZE_5000_PLUS: "5000+", SIZE_5001_PLUS: "5000+" };

export interface Company {
  companyId: string;
  companyName: string | null;
  companySlug: string | null;
  companyUrl: string | null;
  companyLogo: string | null;
  companyTagline: string | null;
  companySize: string | null;
  companyStage: string | null;
  companyBadges: string[];
}

function company(ap: Record<string, any>, s: any): Company {
  const badges = (s?.badges ?? []).map((b: any) => deref(ap, b)).filter(Boolean);
  return {
    companyId: String(s?.id ?? ""),
    companyName: s?.name ?? null,
    companySlug: s?.slug ?? null,
    companyUrl: s?.slug ? `${WELLFOUND}/company/${s.slug}` : null,
    companyLogo: s?.logoUrl ?? null,
    companyTagline: s?.highConcept ?? null,
    companySize: SIZE[s?.companySize] ?? s?.companySize ?? null,
    companyStage: badges.find((b: any) => b.name === "COMPANY_STAGE_BADGE")?.label ?? null,
    companyBadges: badges.map((b: any) => b.label).filter(Boolean),
  };
}

export interface Job extends Company, ReturnType<typeof parseCompensation> {
  jobId: string;
  title: string | null;
  url: string;
  role: string | null;
  roleCategory: string | null;
  jobType: string | null;
  remote: boolean;
  remotePolicy: string | null;
  locations: string[];
  remoteLocations: string[];
  yearsExperienceMin: number | null;
  yearsExperienceMax: number | null;
  compensation: string | null;
  postedAt: string | null;
  description: string | null;
  source: string | null;
}

function job(ap: Record<string, any>, j: any, co: Company): Job {
  const rc = deref(ap, j.remoteConfig);
  return {
    jobId: String(j.id),
    title: j.title ?? null,
    url: `${WELLFOUND}/jobs/${j.id}-${j.slug ?? ""}`.replace(/-$/, ""),
    role: j.primaryRoleTitle ?? null,
    roleCategory: j.primaryRoleParent ?? null,
    jobType: j.jobType ? String(j.jobType).replace(/_/g, "-") : null,
    remote: !!j.remote,
    remotePolicy: rc?.kind ? String(rc.kind).toLowerCase().replace(/_/g, " ") + (rc.wfhFlexible ? " (flexible)" : "") : null,
    locations: j.locationNames ?? [],
    remoteLocations: j.acceptedRemoteLocationNames ?? [],
    yearsExperienceMin: j.yearsExperienceMin ?? null,
    yearsExperienceMax: j.yearsExperienceMax ?? null,
    compensation: j.compensation || null,
    ...parseCompensation(j.compensation),
    postedAt: typeof j.liveStartAt === "number" ? new Date(j.liveStartAt * 1000).toISOString() : null,
    description: j.description ?? htmlToText(j.descriptionSnippet) ?? null,
    source: j.atsSource ?? (j.autoPosted ? "auto-posted" : "wellfound"),
    ...co,
  };
}

export interface SearchPage {
  totalJobs: number | null;
  totalCompanies: number | null;
  pageCount: number | null;
  page: number;
  jobs: Job[];
}

export function parseSearch(html: string): SearchPage | null {
  const ap = apollo(html);
  const t = ap?.ROOT_QUERY?.talent;
  if (!t) return null;
  const key = Object.keys(t).find((k) => k.startsWith("seoLandingPageJobSearchResults") || k.startsWith("jobSearchResults"));
  const res = key ? t[key] : null;
  if (!res?.startups) return null;
  const page = Number(key!.match(/"page":(\d+)/)?.[1] ?? 1);
  const jobs: Job[] = [];
  for (const ref of res.startups) {
    const s = deref(ap!, ref);
    if (!s) continue;
    const co = company(ap!, s);
    for (const jr of s.highlightedJobListings ?? []) {
      const j = deref(ap!, jr);
      if (j?.id) jobs.push(job(ap!, j, co));
    }
  }
  return { totalJobs: res.totalJobCount ?? null, totalCompanies: res.totalStartupCount ?? null, pageCount: res.pageCount ?? null, page, jobs };
}

export interface CompanyDetails {
  companyWebsite: string | null;
  companyDomain: string | null;
  companyLinkedIn: string | null;
  companyTwitter: string | null;
  companyTotalRaised: number | null;
  companyMarkets: string[];
  companyLocations: string[];
  companyTypes: string[];
  companyOpenJobs: number | null;
}

/** A company's /jobs page: its details and every open job (with a shorter description). */
export function parseCompany(html: string): { company: Company & CompanyDetails; jobs: Job[] } | null {
  const ap = apollo(html);
  if (!ap) return null;
  const s = Object.entries(ap).find(([k]) => k.startsWith("Startup:"))?.[1];
  if (!s?.id) return null;
  const tags = (list: any[] | undefined) => (list ?? []).map((t) => deref(ap, t)?.displayName ?? deref(ap, t)?.name).filter(Boolean);
  const co: Company & CompanyDetails = {
    ...company(ap, s),
    companyWebsite: s.companyUrl || null,
    companyDomain: s.domain || null,
    companyLinkedIn: s.linkedInUrl || null,
    companyTwitter: s.twitterUrl || null,
    companyTotalRaised: typeof s.totalRaisedAmount === "number" ? s.totalRaisedAmount : null,
    companyMarkets: tags(s.marketTaggings),
    companyLocations: tags(s.locationTaggings),
    companyTypes: tags(s.companyTypeTaggings),
    companyOpenJobs: s.liveJobListingsCount ?? null,
  };
  const seen = new Set<string>();
  const jobs: Job[] = [];
  for (const [k, v] of Object.entries(ap)) {
    if (!k.startsWith("JobListing:") || !v?.id || seen.has(String(v.id))) continue;
    seen.add(String(v.id));
    jobs.push(job(ap, v, co));
  }
  return { company: co, jobs };
}

/** Wellfound's bot check page ("Security Check"). Retried on another IP, never solved. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || /<title>[^<]*Security Check/i.test(body.slice(0, 4000));
