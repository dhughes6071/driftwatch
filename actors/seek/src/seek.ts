/**
 * SEEK's public job search API and job-details GraphQL, mapped Nov 2026
 * (test/fixtures). Search: /api/jobsearch/v5/search, up to 100 jobs per page
 * and about 550 jobs per search. Counts: /api/jobsearch/v5/counts. Details:
 * POST /graphql "jobDetails". Job pages themselves sit behind a bot check and
 * are never fetched. No login.
 */

export type Country = "AU" | "NZ";

export const SITES: Record<Country, { host: string; siteKey: string; locale: string; zone: string; all: string; tz: string }> = {
  AU: { host: "au.seek.com", siteKey: "AU-Main", locale: "en-AU", zone: "anz-1", all: "All Australia", tz: "Australia/Sydney" },
  NZ: { host: "nz.seek.com", siteKey: "NZ-Main", locale: "en-NZ", zone: "anz-2", all: "All New Zealand", tz: "Pacific/Auckland" },
};

/** SEEK's 30 top-level classifications (ids checked against live results, Nov 2026). */
export const CLASSIFICATIONS: Record<string, string> = {
  "1200": "Accounting", "6251": "Administration & Office Support", "6304": "Advertising, Arts & Media", "1203": "Banking & Financial Services",
  "1204": "Call Centre & Customer Service", "7019": "CEO & General Management", "6163": "Community Services & Development", "1206": "Construction",
  "6076": "Consulting & Strategy", "6263": "Design & Architecture", "6123": "Education & Training", "1209": "Engineering",
  "6205": "Farming, Animals & Conservation", "1210": "Government & Defence", "1211": "Healthcare & Medical", "1212": "Hospitality & Tourism",
  "6317": "Human Resources & Recruitment", "6281": "Information & Communication Technology", "1214": "Insurance & Superannuation", "1216": "Legal",
  "6092": "Manufacturing, Transport & Logistics", "6008": "Marketing & Communications", "6058": "Mining, Resources & Energy", "1220": "Real Estate & Property",
  "6043": "Retail & Consumer Products", "6362": "Sales", "1223": "Science & Technology", "6261": "Self Employment", "6246": "Sport & Recreation",
  "1225": "Trades & Services",
};
export const WORK_TYPES: Record<string, string> = { fulltime: "242", parttime: "243", contract: "244", casual: "245" };
export const ARRANGEMENTS: Record<string, string> = { onsite: "1", hybrid: "2", remote: "3" };
export const AU_STATES = ["New South Wales", "Victoria", "Queensland", "Western Australia", "South Australia", "Tasmania", "Australian Capital Territory", "Northern Territory"];

export interface Filters {
  keywords?: string;
  where?: string;
  classification?: string;
  workType?: string;
  workArrangement?: string;
  dateRange?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryType?: string;
  sortBy?: "relevance" | "date";
}

const ALIASES: Record<string, string> = { it: "6281", ict: "6281", tech: "6281", hr: "6317", recruitment: "6317", admin: "6251", nursing: "1211", health: "1211", trades: "1225", mining: "6058", logistics: "6092", finance: "1203", government: "1210", marketing: "6008" };
const normName = (s: string) => s.toLowerCase().replace(/&/g, " ").replace(/\band\b/g, " ").replace(/[^a-z0-9]+/g, "");

/** A classification given as an id or a name ("Healthcare & Medical", "healthcare", "IT"). */
export function classificationId(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (CLASSIFICATIONS[s]) return s;
  if (ALIASES[s.toLowerCase()]) return ALIASES[s.toLowerCase()];
  const n = normName(s);
  if (!n) return undefined;
  const all = Object.entries(CLASSIFICATIONS).map(([id, name]) => [id, normName(name)] as const);
  return all.find(([, x]) => x === n)?.[0] ?? (n.length >= 4 ? all.find(([, x]) => x.includes(n) || n.includes(x))?.[0] : undefined);
}

function params(c: Country, f: Filters): URLSearchParams {
  const s = SITES[c];
  const p = new URLSearchParams({ siteKey: s.siteKey, sourcesystem: "houston", locale: s.locale });
  if (f.keywords) p.set("keywords", f.keywords);
  p.set("where", f.where || s.all);
  if (f.classification) p.set("classification", f.classification);
  if (f.workType) p.set("worktype", f.workType);
  if (f.workArrangement) p.set("workarrangement", f.workArrangement);
  if (f.dateRange) p.set("daterange", String(f.dateRange));
  if (f.salaryMin || f.salaryMax) {
    p.set("salaryrange", `${f.salaryMin ?? 0}-${f.salaryMax ?? ""}`);
    p.set("salarytype", f.salaryType || "annual");
  }
  if (f.sortBy === "date") p.set("sortmode", "ListedDate");
  return p;
}

export function searchUrl(c: Country, f: Filters, page: number, pageSize = 100): string {
  const p = params(c, f);
  p.set("page", String(page));
  p.set("pageSize", String(pageSize));
  return `https://${SITES[c].host}/api/jobsearch/v5/search?${p}`;
}

/** Filters from a SEEK search link (seek.com.au/nurse-jobs/in-Sydney-NSW?daterange=3 or /jobs?keywords=...). */
export function fromSearchLink(raw: string): { country: Country; filters: Filters } | null {
  let u: URL;
  try {
    u = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const h = u.hostname.toLowerCase();
  const country: Country | null = /seek\.co\.nz$|^nz\.seek\.com$/.test(h) ? "NZ" : /seek\.com\.au$|^au\.seek\.com$/.test(h) ? "AU" : null;
  if (!country) return null;
  const q = u.searchParams;
  const f: Filters = {};
  const path = decodeURIComponent(u.pathname);
  const kw = path.match(/^\/([^/]+?)-jobs(?:\/|$)/)?.[1];
  if (kw) f.keywords = kw.replace(/-/g, " ");
  const cls = path.match(/\/jobs-in-([^/]+)/)?.[1];
  const where = path.match(/\/in-([^/]+)/)?.[1];
  if (where) f.where = where.replace(/-/g, " ");
  if (q.get("keywords")) f.keywords = q.get("keywords")!;
  if (q.get("where")) f.where = q.get("where")!;
  if (q.get("classification")) f.classification = q.get("classification")!.split(",")[0];
  else if (cls) f.classification = classificationId(cls.replace(/-/g, " "));
  if (q.get("worktype")) f.workType = q.get("worktype")!;
  if (q.get("workarrangement")) f.workArrangement = q.get("workarrangement")!;
  if (q.get("daterange")) f.dateRange = Number(q.get("daterange"));
  if (q.get("salaryrange")) {
    const [a, b] = q.get("salaryrange")!.split("-");
    if (a) f.salaryMin = Number(a);
    if (b) f.salaryMax = Number(b);
    f.salaryType = q.get("salarytype") ?? "annual";
  }
  if (q.get("sortmode") === "ListedDate") f.sortBy = "date";
  return { country, filters: f };
}

export interface SearchJob {
  id: string;
  url: string;
  title: string;
  company: string | null;
  advertiserId: string | null;
  location: string | null;
  locations: string[];
  country: string | null;
  classification: string | null;
  subClassification: string | null;
  workTypes: string[];
  workArrangement: string | null;
  salary: string | null;
  listedAt: string | null;
  listedAgo: string | null;
  teaser: string | null;
  bulletPoints: string[];
  isFeatured: boolean;
  logoUrl: string | null;
  companyProfileUrl: string | null;
  roleId: string | null;
}

export function parseSearch(json: any, c: Country): { total: number; jobs: SearchJob[] } | null {
  if (!json || !Array.isArray(json.data)) return null;
  const jobs: SearchJob[] = json.data.map((x: any) => ({
    id: String(x.id),
    url: `https://${SITES[c].host}/job/${x.id}`,
    title: x.title,
    company: x.companyName ?? x.advertiser?.description ?? null,
    advertiserId: x.advertiser?.id ?? null,
    location: x.locations?.[0]?.label ?? null,
    locations: (x.locations ?? []).map((l: any) => l.label).filter(Boolean),
    country: x.locations?.[0]?.countryCode ?? c,
    classification: x.classifications?.[0]?.classification?.description ?? null,
    subClassification: x.classifications?.[0]?.subclassification?.description ?? null,
    workTypes: x.workTypes ?? [],
    workArrangement: x.workArrangements?.displayText || null,
    salary: x.salaryLabel || null,
    listedAt: x.listingDate ?? null,
    listedAgo: x.listingDateDisplay ?? null,
    teaser: x.teaser ?? null,
    bulletPoints: x.bulletPoints ?? [],
    isFeatured: !!x.isFeatured,
    logoUrl: x.branding?.serpLogoUrl ?? null,
    companyProfileUrl: x.employer?.companyUrl ?? null,
    roleId: x.roleId ?? null,
  }));
  return { total: Number(json.totalCount ?? 0), jobs };
}

export function countsUrl(c: Country, f: Filters): string {
  return `https://${SITES[c].host}/api/jobsearch/v5/counts?${params(c, f)}`;
}

export function graphqlRequest(c: Country, id: string): { url: string; body: string; headers: Record<string, string> } {
  const s = SITES[c];
  const query = `query jobDetails($jobId: ID!) { jobDetails(id: $jobId) { job { id title abstract content(platform: WEB) status isExpired isLinkOut expiresAt { dateTimeUtc } listedAt { dateTimeUtc } salary { label currencyLabel(zone: "${s.zone}") } workTypes { label(locale: "${s.locale}") } advertiser { id name(locale: "${s.locale}") isVerified registrationDate { dateTimeUtc } } location { label(locale: "${s.locale}", type: LONG) } classifications { label(languageCode: "en") } contactMatches { type value } products { bullets questionnaire { questions } branding { logo { url } } } shareLink(platform: WEB, zone: "${s.zone}", locale: "${s.locale}") } companyProfile(zone: "${s.zone}") { id name companyNameSlug overview { industry size { description } website { url } } reviewsSummary { overallRating { value numberOfReviews { value } } } } } }`;
  return {
    url: `https://${s.host}/graphql`,
    body: JSON.stringify({ operationName: "jobDetails", variables: { jobId: id }, query }),
    headers: { "content-type": "application/json", accept: "application/json", "seek-request-brand": "seek", "seek-request-country": c },
  };
}

const text = (html: string) =>
  html
    .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr|p|h\d|div|ul|ol|tr)(\s[^>]*)?\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export interface JobDetails {
  description: string | null;
  descriptionHtml: string | null;
  status: string | null;
  isExpired: boolean | null;
  expiresAt: string | null;
  applyOnSeek: boolean | null;
  salaryCurrency: string | null;
  advertiserVerified: boolean | null;
  advertiserSince: string | null;
  emails: string[];
  phones: string[];
  screeningQuestions: string[];
  companyIndustry: string | null;
  companySize: string | null;
  companyWebsite: string | null;
  companyRating: number | null;
  companyReviews: number | null;
  shareLink: string | null;
}

/** The GraphQL answer, or null when the job is gone. */
export function parseDetails(json: any): JobDetails | null {
  const d = json?.data?.jobDetails;
  const j = d?.job;
  if (!j) return null;
  const cp = d.companyProfile;
  const contacts = j.contactMatches ?? [];
  return {
    description: j.content ? text(j.content) : null,
    descriptionHtml: j.content ?? null,
    status: j.status ?? null,
    isExpired: j.isExpired ?? null,
    expiresAt: j.expiresAt?.dateTimeUtc ?? null,
    applyOnSeek: j.isLinkOut == null ? null : !j.isLinkOut,
    salaryCurrency: j.salary?.currencyLabel ?? null,
    advertiserVerified: j.advertiser?.isVerified ?? null,
    advertiserSince: j.advertiser?.registrationDate?.dateTimeUtc ?? null,
    emails: contacts.filter((x: any) => /email/i.test(x.type)).map((x: any) => x.value),
    phones: contacts.filter((x: any) => /phone/i.test(x.type)).map((x: any) => x.value),
    screeningQuestions: j.products?.questionnaire?.questions ?? [],
    companyIndustry: cp?.overview?.industry ?? null,
    companySize: cp?.overview?.size?.description ?? null,
    companyWebsite: cp?.overview?.website?.url ?? null,
    companyRating: cp?.reviewsSummary?.overallRating?.value ?? null,
    companyReviews: cp?.reviewsSummary?.overallRating?.numberOfReviews?.value ?? null,
    shareLink: j.shareLink ?? null,
  };
}
