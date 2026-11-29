# Dice Jobs Scraper

Get **tech jobs from Dice.com** as clean JSON, CSV or Excel, by **keywords and location** with
Dice's own filters: **posted date, full-time or contract, remote / hybrid / on-site, direct hire or
recruiter, easy apply**. Every job comes with the **full description, the skills list, salary
(text and numbers), company, logo, location, posted and expiry dates**, all included in one price.
No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **IT staffing and recruiting firms:** fresh contract and full-time openings by skill and city.
- **Sales teams:** companies hiring for the technology you sell (Snowflake, Kubernetes, SAP…).
- **Job boards and aggregators:** a steady feed of US tech jobs with full descriptions.
- **Market research:** demand for skills, contract vs full-time mix, and pay ranges by city.

**A real result** (data engineer search; description, summary and skills shortened):

```json
{
  "jobId": "d4728510-a4c3-4bb5-8c6f-497e7df40d78",
  "url": "https://www.dice.com/job-detail/d4728510-a4c3-4bb5-8c6f-497e7df40d78",
  "title": "Data Engineer",
  "company": "Booz Allen Hamilton",
  "companyProfileUrl": "https://www.dice.com/company-profile/3ea34b07-fec0-5f54-a0e9-202d447a70d7",
  "location": "Albuquerque, New Mexico, USA",
  "city": "Albuquerque",
  "state": "NM",
  "employmentType": "Full-time",
  "employerType": "Direct Hire",
  "workplaceTypes": ["On-Site"],
  "isRemote": false,
  "easyApply": false,
  "salary": "USD 61,900.00 - 141,000.00 per year",
  "salaryMin": 61900,
  "salaryMax": 141000,
  "salaryPeriod": "year",
  "postedAt": "2026-10-22T08:06:04Z",
  "updatedAt": "2026-11-28T21:14:30Z",
  "validThrough": "2026-12-29T21:14:30.000Z",
  "postalCode": "87101",
  "skills": ["Data Modeling", "Python", "PostgreSQL", "PySpark", "Docker", "Amazon Web Services", "…"],
  "description": "Job Number: R0252089\n\nData Engineer\nThe Opportunity:\n\nAs a data engineer, you know that organizing data can yield pivotal insights …"
}
```

## How to use it

1. Add **keywords**, one search per line (python developer, data engineer, devops…).
2. Optionally set a **location** (city, state or zip) and **radius**, or leave it empty for the
   whole US.
3. Pick filters: **posted within**, **employment type**, **workplace**, **employer type**,
   **easy apply only**. Or paste **Dice search links** (they keep their own filters) or
   **job links**.
4. Click **Start**.

## Why this one

- **Full description and skills in every row**, at the same price. No second Actor, no extra event.
- **Salary as numbers:** `salaryMin`, `salaryMax` and `salaryPeriod` (year or hour), parsed from
  Dice's free-text salary, with the original text kept.
- **All of Dice's filters**, including contract vs third-party and recruiter vs direct hire.
- **Fast:** 500 jobs with full details in about 90 seconds in our cloud tests.

## Pricing

| Event | Price |
|---|---|
| Job (with full description and skills) | **$1.00 per 1,000 jobs** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum jobs in total** is a hard cap, and Apify's maximum cost per run also
works: if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so
far.

## Input

| Field | What it does |
|---|---|
| `keywords` | Job searches, one per line. |
| `location`, `radius` | City, state or zip, and miles around it (empty: all of the US). |
| `postedWithinDays` | Any time, today, last 3 days or last 7 days. |
| `employmentTypes` | Full-time, part-time, contract, third party. |
| `workplaceTypes` | Remote, hybrid, on-site. |
| `employerTypes` | Direct hire or recruiter. |
| `easyApply` | Only jobs with Dice's easy apply. |
| `startUrls` | Dice search links or job links. |
| `maxJobsPerSearch` | Cap per search (default 100). |
| `includeDetails` | Open each job page for the full description and skills (default on, same price). |
| `maxResults` | Hard cap on jobs for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `jobId`, `url`, `title`, `summary`, `description`, `descriptionHtml`, `skills` | The job |
| `company`, `companyLogo`, `companyProfileUrl` | The employer |
| `location`, `city`, `state`, `country`, `postalCode`, `workplaceTypes`, `isRemote` | Where |
| `employmentType`, `employmentTypeSchema`, `employerType`, `easyApply` | Job type |
| `salary`, `salaryMin`, `salaryMax`, `salaryPeriod`, `salaryCurrency` | Pay |
| `postedAt`, `updatedAt`, `validThrough` | Dates |
| `searchQuery`, `detailsError`, `scrapedAt` | Context |

## Examples

**Remote Python contracts posted in the last 3 days**
```json
{ "keywords": ["python developer"], "postedWithinDays": "3", "employmentTypes": ["contract"], "workplaceTypes": ["remote"] }
```

**Data and cloud jobs around Dallas, direct hire only**
```json
{ "keywords": ["data engineer", "aws architect"], "location": "Dallas, TX", "radius": 50, "employerTypes": ["direct"] }
```

**A Dice search you already set up**
```json
{ "startUrls": ["https://www.dice.com/jobs?q=salesforce&filters.employmentType=CONTRACTS"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "dice": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/dice-jobs-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http dice "https://mcp.apify.com?tools=viridian_layout_ea2/dice-jobs-scraper"
```

Then ask, for example: *"Find remote Kubernetes contract jobs posted on Dice this week and list
the companies with the highest hourly rates."*

## Notes

- Not affiliated with or endorsed by Dice. It reads Dice's public job pages, the same ones anyone
  sees without logging in.
- Dice shows 30 jobs per page. Salary is whatever the employer wrote; many say "Depends on
  experience", and then the number fields are empty. `salaryPeriod` is guessed from the amount when
  the text doesn't say (under 500 is treated as hourly).
- A job that was taken down between the search and its page still comes back with its search
  data and `detailsError` set.
