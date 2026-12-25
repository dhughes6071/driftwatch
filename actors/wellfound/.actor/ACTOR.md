# Wellfound (AngelList) Jobs Scraper — Startup Salary & Equity

Get **startup jobs from Wellfound** (formerly AngelList Talent) as clean JSON, CSV or Excel, by
**role, city or remote**. You get the **salary range and equity range as numbers** where the startup
gives them, remote policy, locations, years of experience, job type and posting date, plus the startup's **size, stage and badges** (YC funded, recently funded, top
investors, valuation). Turn on **company details** to add each startup's **website, domain,
LinkedIn, Twitter, total raised, markets and open job count**. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Recruiters and agencies:** startups hiring for the roles you place, with funding and size.
- **Sales and investors:** fast-growing, recently funded startups and what they're hiring for.
- **Job seekers and job boards:** startup jobs with real salary and equity numbers.
- **Salary research:** salary and equity ranges by role, city and company stage.

**A real result** (data scientist in San Francisco, with company details):

```json
{
  "jobId": "4302114",
  "title": "Data Scientist",
  "url": "https://wellfound.com/jobs/4302114-data-scientist",
  "jobType": "full-time",
  "remote": false,
  "locations": ["New York City", "San Francisco"],
  "salaryText": "$115k – $174k",
  "salaryMin": 115000,
  "salaryMax": 174000,
  "salaryCurrency": "$",
  "postedAt": "2026-06-04T21:23:42.000Z",
  "companyName": "Pave",
  "companyTagline": "Plan, communicate, and benchmark your compensation in real-time",
  "companySize": "51-200",
  "companyStage": "Scale Stage",
  "companyBadges": ["B2B", "Scale Stage", "Top Investors", "YC Funded", "Valuation $1B+"],
  "companyWebsite": "https://pave.com",
  "companyLinkedIn": "https://www.linkedin.com/company/pave/",
  "companyTotalRaised": 146890000,
  "companyMarkets": ["SaaS", "B2B", "Fin Tech"],
  "companyOpenJobs": 18
}
```

## How to use it

1. Add **roles** (software engineer, product designer, data scientist…) and **locations**
   (San Francisco, New York, London… or `remote`). Each role is searched in each location.
   Or paste **Wellfound links**: role, location and remote pages, or company pages.
2. Optionally keep only certain **job types**, **remote** jobs, a **minimum salary**, or jobs
   **posted in the last N days**.
3. Turn on **company details** for website, LinkedIn and funding, and **all jobs of each company**
   if you want every open job at the startups found.
4. Click **Start**.

## Why this one

- **Salary and equity as numbers:** `salaryMin`, `salaryMax`, `equityMin`, `equityMax`, ready to
  sort and filter.
- **Funding signals on every job:** stage, YC, recently funded, top investors, valuation badges.
- **Company details and every open job** of each startup when you need them.
- **Fast and cheap:** 1,500 jobs in 26 seconds in our tests.

## Pricing

| Event | Price |
|---|---|
| Job | **$1.00 per 1,000 jobs** |
| Job with company details | **$2.00 per 1,000 jobs** |

A job with company details is charged once, at that price (not both). If the company's page fails,
it is charged as a plain job, with a `detailsError` note. Plus Apify's standard
run-start fee. Paid Apify plans get store discounts. Proxy and compute costs are included.
**Maximum jobs in total** is a hard cap, and Apify's maximum cost per run also works: if your
limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `roles` | Roles, one per line. |
| `locations` | Cities or `remote`, one per line (empty: all locations). |
| `startUrls` | Wellfound role / location / remote pages, or company pages. |
| `jobTypes` | `full-time`, `contract`, `internship`, `cofounder`. |
| `remoteOnly` | Keep only remote jobs. |
| `minSalary` | Keep jobs whose salary range reaches at least this. |
| `postedWithinDays` | Keep jobs posted in the last N days. |
| `maxJobsPerSearch` | Cap per search (default 500). |
| `includeCompanyDetails` | Add website, LinkedIn, funding and markets (default off). |
| `allCompanyJobs` | Also add each company's other open jobs (needs company details). |
| `maxResults` | Hard cap on jobs for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `jobId`, `title`, `url`, `role`, `roleCategory`, `jobType` | The job |
| `remote`, `remotePolicy`, `locations`, `remoteLocations` | Where |
| `salaryText`, `salaryMin`, `salaryMax`, `salaryCurrency` | Salary |
| `equityText`, `equityMin`, `equityMax`, `compensation` | Equity (percent) and the original text |
| `yearsExperienceMin`, `yearsExperienceMax`, `postedAt`, `source` | Details |
| `description` | A short description, only on the extra jobs that `allCompanyJobs` or a company link adds. Wellfound's search pages no longer include descriptions, so it is empty on searched jobs. |
| `companyName`, `companyUrl`, `companyLogo`, `companyTagline`, `companySize`, `companyStage`, `companyBadges` | The startup |
| `companyWebsite`, `companyDomain`, `companyLinkedIn`, `companyTwitter`, `companyTotalRaised`, `companyMarkets`, `companyLocations`, `companyTypes`, `companyOpenJobs` | With company details |
| `matchedSearch`, `searchQuery`, `detailsError`, `scrapedAt` | Context |

## Examples

**Remote engineering jobs posted this week, $150k+**
```json
{ "roles": ["software engineer", "backend engineer"], "locations": ["remote"], "postedWithinDays": 7, "minSalary": 150000 }
```

**Every open job at YC startups hiring designers in New York, with funding**
```json
{ "roles": ["product designer"], "locations": ["New York"], "includeCompanyDetails": true, "allCompanyJobs": true }
```

**All jobs at specific startups**
```json
{ "startUrls": ["https://wellfound.com/company/tasklet", "https://wellfound.com/company/pave-3"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "wellfound": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/wellfound-jobs-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http wellfound "https://mcp.apify.com?tools=viridian_layout_ea2/wellfound-jobs-scraper"
```

Then ask, for example: *"Find remote product manager jobs at recently funded startups on
Wellfound and list the ones offering equity, highest salary first."*

## Notes

- Not affiliated with or endorsed by Wellfound. It reads Wellfound's public job pages, the same
  ones anyone sees without logging in.
- Wellfound's search shows up to 3 matching jobs per company; turn on company details and all jobs
  of each company to get every open job at those startups.
- Wellfound sometimes shows a security check. The Actor never solves it; it asks again from
  another IP.
- Salary text is as the company wrote it; jobs without a salary have empty salary fields.
