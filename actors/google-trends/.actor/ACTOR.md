# Google Trends Scraper & API — Interest, Regions, Trending Now

Get **Google Trends data for any keyword**, the same numbers you see on
[trends.google.com](https://trends.google.com/trends/explore), as clean JSON, CSV or Excel:
interest over time, interest by state or country, top and rising related searches, and
comparisons of up to 5 keywords. Or get **every trending search** in any country (hundreds, not
just the top 10), with search volume, growth and category. Any time
range, category or Google search type (web, YouTube, Shopping, News, Images). No coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **SEO and content teams:** find rising queries before they peak and plan content around them.
- **E-commerce and product teams:** compare product demand (and seasonality) across states.
- **Marketers and analysts:** track brands against competitors week by week.
- **Researchers and AI projects:** pull clean, comparable interest data for hundreds of terms.

**A real result** ("air fryer, instant pot", United States, past 12 months; long lists shortened):

```json
{
  "searchTerms": ["air fryer", "instant pot"],
  "geo": "US",
  "timeRange": "today 12-m",
  "averageInterest": { "air fryer": 67, "instant pot": 21 },
  "latestInterest": { "air fryer": 62, "instant pot": 19 },
  "peak": {
    "air fryer": { "date": "2026-04-12T00:00:00.000Z", "label": "Apr 12 – 18, 2026" },
    "instant pot": { "date": "2026-04-12T00:00:00.000Z", "label": "Apr 12 – 18, 2026" }
  },
  "interestOverTime": [
    { "date": "2026-11-22T00:00:00.000Z", "label": "Nov 22 – 28, 2026", "values": { "air fryer": 70, "instant pot": 24 }, "partial": true }
  ],
  "interestByRegion": [
    { "geoCode": "US-MS", "geoName": "Mississippi", "values": { "air fryer": 84, "instant pot": 16 } }
  ],
  "relatedQueries": {
    "air fryer": {
      "top": [{ "query": "air fryer chicken", "value": 100 }, { "query": "air fryer oven", "value": 73 }],
      "rising": [{ "query": "best air fryer 2026", "value": 4250, "label": "+4,250%" }]
    }
  },
  "exploreUrl": "https://trends.google.com/trends/explore?q=air+fryer%2Cinstant+pot&date=today+12-m&geo=US&hl=en-US"
}
```

Values are Google's 0–100 scale: 100 is the peak for the terms, place and time you chose.

## How to use it

1. Add search terms, one per line. To **compare** terms, put up to 5 on one line separated by
   commas: `air fryer, instant pot`.
2. Pick a country (or a US state like `US-CA`, or leave it empty for worldwide) and a time range.
3. Optionally narrow by category (to tell "jaguar" the car from the animal) or search type.
4. Click **Start**. Each line becomes one row.

For **trending searches**, set *What to get* to **Trending now**, list country codes, and pick a
window (past 4 hours, 24 hours, 48 hours or 7 days) and, if you like, categories.

## Why this one

- **Everything in one row.** Timeline, regions, related queries, averages, the latest value and
  the peak week come together, so a spreadsheet is ready without joining files.
- **Comparisons work exactly like the website.** Up to 5 terms per line, on one shared scale.
- **Every Trends filter:** 240+ countries and their states, 9 time ranges plus custom dates,
  25 categories, and web, YouTube, Shopping, News or Image search.
- **Reliable at volume.** Requests are spread over Apify's residential proxies (included in
  the price) and paced to stay under Google's limits.
- **The full Trending Now list:** every trending search Google shows for a country (555 for the
  US in one day of testing), not just the 10 in its RSS feed, with volume, growth, related
  searches and category.
- **A third of the price** of the most popular Google Trends Actor, with no extra per-run fee.

## Pricing

| Event | Price |
|---|---|
| Search (one row: a keyword or a comparison, with all its data) | **$2.00 per 1,000** |
| Trending search (one row) | **$1.00 per 1,000** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. **Maximum results**
is a hard cap, and Apify's maximum cost per run also works: if your limit is reached mid-run,
the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `mode` | `explore` (default) or `trendingNow`. |
| `searchTerms` | One search per line; up to 5 comma-separated terms on a line are compared. |
| `geo` | Country code (`US`), state (`US-CA`) or name. Empty = worldwide. |
| `timeRange` | `now 1-H`, `now 4-H`, `now 1-d`, `now 7-d`, `today 1-m`, `today 3-m`, `today 12-m` (default), `today 5-y`, `all`. |
| `customTimeRange` | Two dates, `2025-01-01 2025-06-30`. Overrides `timeRange`. |
| `category` | Google Trends category id, e.g. `47` Autos & Vehicles. `0` = all. |
| `property` | Empty for web search, or `youtube`, `froogle` (Shopping), `news`, `images`. |
| `includeRegions` / `includeRelated` | Turn the region breakdown or related searches off to save time. |
| `trendingCountries` | Country codes for trending-now mode. |
| `trendingHours` | `4`, `24` (default), `48` or `168` hours. |
| `trendingCategories` | Only these categories, e.g. `Sports`, `Technology`, `Shopping`. |
| `onlyActiveTrends` / `maxTrendsPerCountry` | Skip ended trends; cap per country (default 100). |
| `maxResults` | Hard cap on rows: your cost control. |

## Output

| Field | Description |
|---|---|
| `searchTerms`, `geo`, `timeRange`, `category`, `property` | What was searched |
| `averageInterest` | Each term's average over the period (0–100) |
| `latestInterest` | Each term's last complete data point |
| `peak` | When each term peaked |
| `interestOverTime` | Every data point: `date`, `label`, `values` per term (`partial` marks an unfinished period) |
| `interestByRegion` | States or countries with data, highest first, `values` per term |
| `relatedQueries` | Per term: Google's `top` and `rising` related queries (rising shows `+250%` or `Breakout`) |
| `relatedTopics` | Per term, when Google shows them |
| `exploreUrl` | The same chart on Google Trends |

Trending-now rows have `country`, `window`, `rank`, `title`, `searchVolume` and `approxTraffic`
(e.g. `200K+`), `volumeGrowthPercent`, `active` (still rising), `startedAt`, `endedAt`,
`relatedSearches`, `categories`, `exploreUrl`, and for the top stories `picture` and `news`
(title, url, source).

## Examples

**Compare three brands across US states, past 90 days**
```json
{ "searchTerms": ["nike, adidas, new balance"], "geo": "US", "timeRange": "today 3-m" }
```

**YouTube search interest, worldwide, 5 years**
```json
{ "searchTerms": ["minecraft", "roblox"], "geo": "", "timeRange": "today 5-y", "property": "youtube" }
```

**Trending searches in the US, UK and India right now**
```json
{ "mode": "trendingNow", "trendingCountries": ["US", "GB", "IN"] }
```

**This week's rising sports and tech trends in the US**
```json
{ "mode": "trendingNow", "trendingCountries": ["US"], "trendingHours": "168", "trendingCategories": ["Sports", "Technology"], "onlyActiveTrends": true }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-trends": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-trends-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http google-trends "https://mcp.apify.com?tools=viridian_layout_ea2/google-trends-scraper"
```

Then ask, for example: *"Is 'air fryer' still growing in the US? Compare it with 'instant pot'
over 5 years and list the fastest-rising related searches."*

## Notes

- Not affiliated with or endorsed by Google. It reads the same public data as trends.google.com.
- Google Trends numbers are relative (0–100) within each search. Compare terms by putting them
  on the same line, not by comparing separate rows.
- Trending now returns Google's full Trending Now list for each country; news links come from
  Google's feed and are attached to the trends that appear in it.
- Very rare terms may have no data; their rows come back with empty values.
