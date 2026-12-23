# Ashby Jobs API — 29K Jobs from 1,200+ Companies + Salaries

Search **every open job on Ashby** (`jobs.ashbyhq.com`) in seconds: more than 29,000 roles
from 1,200+ companies, including OpenAI, Notion, Ramp, Snowflake, Harvey, ClickHouse, Airwallex
and Skydio, refreshed every night. Get job titles, companies, locations, posting dates,
descriptions, and **salaries on 43% of jobs**, as clean JSON, CSV or Excel. You don't need any
coding, company lists, proxies or servers.

*Built and maintained by CMM Research.* Missing a company, or need a custom feed?
Email us at [chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Startup job boards and newsletters.** Ashby is where fast-growing startups hire. Schedule a
  daily search with `onlyNewSinceLastRun` and get a clean feed with no duplicates.
- **Recruiters and sales teams.** See which startups are hiring for what, right now.
- **Salary research.** Ashby publishes pay as data, so 43% of roles come with a real range.
- **AI and data projects.** A structured, deduplicated dataset of startup jobs without running a
  scraper.

**A real result** (from a 21 Nov 2026 search):

```json
{
  "title": "FinOps Specialist, Production Engineering",
  "companyName": "ramp",
  "company": "ramp",
  "location": "New York, NY (HQ)",
  "additionalLocations": [],
  "remote": false,
  "department": "Engineering",
  "postedAt": "2026-11-19T18:02:36.287Z",
  "employmentType": "FullTime",
  "salaryMin": 180000,
  "salaryMax": 247000,
  "salaryCurrency": "USD",
  "salaryPeriod": "year",
  "salaryText": "$180K – $247K",
  "url": "https://jobs.ashbyhq.com/ramp/da40ed6e-1c32-4284-89f5-2ad0813b8d49",
  "ats": "ashby"
}
```

Every job can also include its description (plain text, up to 8,000 characters) and the fields
listed under **Output** below.

## Run it on a schedule

It works best as a daily feed of new jobs rather than a one-off pull:

1. Set your filters, turn on **`onlyNewSinceLastRun`**, and save the input as a task.
2. In Apify Console, go to **Schedules**, create a schedule, add the task and pick **daily**.
3. On the task's **Integrations** tab, send each run's results to email, Slack, Google Sheets,
   Zapier, Make or a webhook.

The first run returns everything that matches. Every run after that returns only roles added
since this search last ran, so you never pay twice for the same job.

## Why this one

- **No company list needed.** Other Ashby scrapers make you supply the companies. This one
  already knows 1,200+ of them, so a search covers all of Ashby at once. Want only a few
  companies? Use `companyKeywords`.
- **Fast.** Every Ashby job board is collected once a day into an index, so a search doesn't
  crawl 1,300 sites while you wait. A typical search finishes in 10–30 seconds.
- **Pay ranges as data.** Ashby's own structured compensation is used, split into
  `salaryMin` / `salaryMax` / `salaryCurrency` / `salaryPeriod`, annualised into
  `salaryAnnualMin` / `salaryAnnualMax`, and filterable.
- **Only what's new, on a schedule.** `onlyNewSinceLastRun` returns only roles added since the
  last run.
- **Pay only for what you get.** Filters run before charging.

## Pricing

**$1.50 per 1,000 jobs** on Apify's Free plan, **$1.35** on Starter, **$1.20** on Scale and
**$1.05** on Business, plus Apify's standard run-start fee. Platform usage is included, so you are not
billed for compute separately.

- **`maxJobs`** is a hard cap per run.
- **Apify's maximum cost per run** also works: if the limit is reached mid-run, the Actor
  stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `titleKeywords` / `titleExcludeKeywords` | Case-insensitive "contains" filters on the job title. |
| `locationKeywords` | Matches any listed location or the country. |
| `companyKeywords` | Matches the company name or its Ashby id (`jobs.ashbyhq.com/<id>`). |
| `postedWithinDays` | Only recent roles. |
| `onlyNewSinceLastRun` | Only roles added since this same search last ran. The first run returns everything that matches. Changing any filter starts a new history. |
| `monitorName` | Optional. Keeps two searches with identical filters on separate histories (e.g. one per client). |
| `remoteOnly` | Only roles whose location or workplace label says remote. |
| `onlyWithSalary` | Only roles that state pay. |
| `minAnnualSalary` | Only roles whose pay range reaches at least this per year, in the job's own currency. |
| `salaryCurrencies` | Only roles paying in these currencies, e.g. `USD`, `EUR`. |
| `includeDescription` | Adds the job description as plain text (up to 8,000 characters). |
| `maxJobs` / `maxJobsPerCompany` | Caps on results, and your cost control. |

## Output

| Field | Description |
|---|---|
| `id` | Stable identifier |
| `title` | Role title |
| `companyName` / `company` | The company's Ashby id, e.g. `openai` (Ashby's job board doesn't publish a display name) |
| `location` / `additionalLocations` / `country` | Every listed location |
| `remote` / `remoteEligible` / `workplaceType` | Remote signals, and the company's own workplace label |
| `department` | Team or job category |
| `postedAt` | When the company posted the role |
| `firstSeenAt` | When the index first saw it |
| `employmentType` | Full time, part time, contract… |
| `salaryMin` / `salaryMax` / `salaryCurrency` / `salaryPeriod` | Stated pay, e.g. 160000 / 265000 / USD / year. Null when none is stated |
| `salaryAnnualMin` / `salaryAnnualMax` | The same range per year |
| `salaryText` / `salarySource` | The pay as published, and whether it came as data (`structured`) or from the description |
| `url` | Apply link on the company's Ashby job board |
| `description` | Plain-text description (optional) |
| `ats` | Always `ashby` |
| `indexedAt` | When the index this run read was built |

Need more than Ashby? The same fields come from our
[Career Site Jobs API](https://apify.com/viridian_layout_ea2/career-site-jobs-api) (1.6M+ jobs
from 18 hiring systems) and our live
[Greenhouse, Lever & Ashby Jobs API](https://apify.com/viridian_layout_ea2/company-career-site-jobs).

## Examples

**Remote engineering roles, last 7 days**
```json
{ "titleKeywords": ["engineer"], "remoteOnly": true, "postedWithinDays": 7 }
```

**Account executives in New York paying $120k+**
```json
{ "titleKeywords": ["account executive"], "locationKeywords": ["New York", "NY"], "minAnnualSalary": 120000, "salaryCurrencies": ["USD"] }
```

**Everything OpenAI and Notion have open**
```json
{ "companyKeywords": ["OpenAI", "Notion"], "maxJobs": 5000 }
```

**Daily feed of new Ashby jobs (schedule it once a day)**
```json
{ "postedWithinDays": 2, "onlyNewSinceLastRun": true, "includeDescription": false, "maxJobs": 10000 }
```

## Instant API (Standby mode)

Need results inside your own app in a second or two, without starting a run? This Actor also
runs in **Standby mode**: it stays warm as a web API, and each request is one search.

```bash
curl "https://viridian-layout-ea2--ashby-jobs-api.apify.actor/?titleKeywords=engineer&remoteOnly=true&maxJobs=50" \
  -H "Authorization: Bearer YOUR_APIFY_TOKEN"
```

Every input field works as a URL parameter; list fields take comma-separated values. Or POST
the same JSON input you would give a run. The answer is JSON:
`{"count", "stoppedBecause", "indexedAt", "jobs": [...]}`. Same price as a run, up to 5,000 jobs
per request.

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "ashby-jobs": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/ashby-jobs-api"
    }
  }
}
```

The first time it connects, a browser window opens so you can sign in to Apify. If your
client can't do that, add `"headers": { "Authorization": "Bearer <YOUR_APIFY_TOKEN>" }`.

In Claude Code, run this once:

```bash
claude mcp add --transport http ashby-jobs "https://mcp.apify.com?tools=viridian_layout_ea2/ashby-jobs-api"
```

Then ask in plain English, for example:

- *"Which AI startups on Ashby posted remote engineering roles this week? Make a table with pay."*
- *"List every open role at OpenAI with titles, locations and salary ranges."*

Runs started by an agent are billed like any other run, per job returned.

## Notes

- The index is rebuilt once a day; every job's `indexedAt` says when. For one company's roles
  to the minute, use the live Actor linked above.
- Roles disappear from the index within a few days of the company closing them.
- `onlyNewSinceLastRun` remembers each search in a key-value store named
  `career-site-jobs-monitor` in your own Apify account. Set `maxJobs` comfortably above a day's
  volume, because new roles a run doesn't deliver are not offered again.
