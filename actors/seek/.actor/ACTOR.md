# SEEK Jobs Scraper

> **Currently not working: SEEK is blocking automated access.** Runs fail and return no jobs, so
> please don't start or schedule this Actor for now (last checked 23 December 2026).

Get **job ads from SEEK Australia and New Zealand** (seek.com.au, seek.co.nz) as clean JSON, CSV or
Excel, with the **full job description included in the price**. Every job also comes with salary,
work type, remote/hybrid, classification, listing and **expiry dates**, whether you apply **on SEEK
or on the employer's site**, **verified advertiser**, emails and phone numbers written in the ad,
the **screening questions**, and the **company profile** (industry, size, website, rating and
reviews). Search by keywords, paste SEEK search links, or just pick filters. Goes **past SEEK's
~550-results-per-search limit**. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Recruiters and staffing agencies:** find employers hiring for the roles you place, with
  contacts and company details.
- **Job boards and aggregators:** a full daily feed of Australian and New Zealand jobs.
- **Salary and labour-market research:** salaries, work types and remote work by classification
  and region.
- **Job seekers and career tools:** alerts and dashboards with full descriptions.

**A real result** (a search for "accountant"; description and questions shortened):

```json
{
  "id": "96116734",
  "url": "https://au.seek.com/job/96116734",
  "title": "Assistant Accountant",
  "company": "One Tree Community Services Inc",
  "location": "Sunshine West, Melbourne VIC",
  "classification": "Accounting",
  "subClassification": "Financial Accounting & Reporting",
  "workTypes": ["Full time"],
  "workArrangement": "Hybrid",
  "salary": "$87,497 per annum + superannuation",
  "listedAt": "2026-11-25T06:21:37Z",
  "bulletPoints": ["Not-for-profit National Community Services Organisation", "Bachelor Qualified | Assistant Accountant", "Tech One, HR3 and XAP systems experience highly valued"],
  "description": "Assistant Accountant\nFull-Time | Hybrid Working Arrangement | Sunshine West, Melbourne\n$87,497 per annum + Superannuation\n\nAre you an accountant who wants your …",
  "expiresAt": "2026-12-25T06:21:00.000Z",
  "applyOnSeek": true,
  "advertiserVerified": true,
  "screeningQuestions": ["Which of the following statements best describes your right to work in Australia?", "How many years of accounting experience do you have?", "…"],
  "companyIndustry": "Social & Welfare Services",
  "companyRating": 3.9,
  "companyReviews": 52
}
```

## How to use it

1. Add **keywords** (one search per line), or paste **SEEK search links**, or leave both empty and
   pick a **classification** and/or **location** to list every job there.
2. Choose **Australia** or **New Zealand** and optionally filter by location, classification, work
   type, remote options, salary and how recently jobs were listed.
3. Set **Maximum jobs per search**. Above about 550, the Actor splits the search by
   classification, work type and state so you get more than SEEK shows in one search.
4. Click **Start**.

## Why this one

- **Full descriptions included:** no extra charge for details, unlike most SEEK scrapers.
- **More than SEEK shows:** 1,500 Healthcare & Medical jobs from one search in about 10 seconds in
  our tests (without details).
- **Things the list page doesn't show:** expiry date, apply on SEEK or externally, verified
  advertiser, contacts in the ad, screening questions, company rating and size.
- **Australia and New Zealand** in one Actor, with SEEK's own filters.
- **Fast and cheap:** 1,000 jobs with full details in about a minute in our tests.

## Pricing

| Event | Price |
|---|---|
| Job (with full details) | **$1.00 per 1,000 jobs** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum jobs in total** is a hard cap, and Apify's maximum cost per run also works:
if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `keywords` | Searches, one per line. |
| `startUrls` | SEEK search links (seek.com.au or seek.co.nz). |
| `country` | `AU` (default) or `NZ`. |
| `location` | City, region or state as on SEEK (e.g. `Sydney NSW`, `Queensland`, `All Auckland`). |
| `classification` | One of SEEK's 30 classifications. |
| `workType` | `fulltime`, `parttime`, `contract` or `casual`. |
| `workArrangement` | `onsite`, `hybrid` or `remote`. |
| `postedWithinDays` | `1`, `3`, `7`, `14` or `31`. |
| `salaryMin`, `salaryMax`, `salaryType` | Salary filter, `annual` or `hourly`. |
| `sortBy` | `relevance` or `date`. |
| `maxJobsPerSearch` | Cap per search (default 100; above ~550 uses splitting). |
| `includeDetails` | Full description and details (default on, included in the price). |
| `maxResults` | Hard cap on jobs for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `id`, `url`, `title` | The job |
| `company`, `advertiserId`, `companyProfileUrl`, `logoUrl` | The employer |
| `location`, `locations`, `country` | Where |
| `classification`, `subClassification`, `roleId` | Category |
| `workTypes`, `workArrangement`, `salary` | Terms |
| `listedAt`, `listedAgo`, `isFeatured`, `teaser`, `bulletPoints` | Listing |
| `description`, `descriptionHtml` | Full job description (text and HTML) |
| `status`, `isExpired`, `expiresAt`, `applyOnSeek`, `shareLink` | Status and how to apply |
| `advertiserVerified`, `advertiserSince` | Advertiser |
| `emails`, `phones` | Contacts written in the ad (when there are any) |
| `screeningQuestions` | The employer's application questions |
| `companyIndustry`, `companySize`, `companyWebsite`, `companyRating`, `companyReviews` | Company profile |
| `searchQuery`, `scrapedAt` | Context |

## Examples

**Nursing jobs in Sydney listed this week**
```json
{ "keywords": ["registered nurse"], "location": "Sydney NSW", "postedWithinDays": "7", "maxJobsPerSearch": 500 }
```

**Every remote IT job in Australia**
```json
{ "classification": "6281", "workArrangement": "remote", "maxJobsPerSearch": 5000 }
```

**New Zealand, from a SEEK link**
```json
{ "startUrls": ["https://www.seek.co.nz/software-developer-jobs/in-All-Auckland?daterange=14"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "seek-jobs": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/seek-jobs-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http seek-jobs "https://mcp.apify.com?tools=viridian_layout_ea2/seek-jobs-scraper"
```

Then ask, for example: *"Find hybrid data analyst jobs in Melbourne listed this week on SEEK and
compare their salaries."*

## Notes

- Not affiliated with or endorsed by SEEK. It reads SEEK's public job search, the same data anyone
  sees without logging in.
- Salaries are shown as the advertiser wrote them; many ads don't show a salary.
- Jobs that expire while a run is going are delivered with a `detailsError` note.
