# Google News Scraper

Get **Google News articles** as clean JSON, CSV or Excel: headline, publisher, publish time and
**the real article URL** (not Google's redirect link), from **keyword searches**, **topics**
(business, technology, sports...) or **top stories**, in **40+ country and language editions**.
Date ranges go past Google's 100-result limit, and only-new mode turns any search into a news
alert. No API key, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **PR and communications teams:** track every mention of your brand, executives or competitors.
- **Investors and analysts:** follow news on companies, sectors and markets, with exact times.
- **Media monitoring and AI projects:** feed fresh, dated articles into dashboards, alerts or LLMs.
- **Researchers:** build news datasets for any topic, period and country.

**A real result** (Technology topic, US edition):

```json
{
  "title": "MacBook Air Black Friday Deals Now Live With Massive $399 Savings",
  "source": "MacRumors",
  "sourceUrl": "https://www.macrumors.com",
  "publishedAt": "2026-11-26T15:31:07.000Z",
  "url": "https://www.macrumors.com/2026/11/26/macbook-air-black-friday-deals-3/",
  "googleNewsUrl": "https://news.google.com/rss/articles/CBMiekFVX3lxTE02RDVOaEQ…",
  "query": "topic: TECHNOLOGY",
  "position": 8,
  "edition": "US:en",
  "relatedArticles": [
    { "title": "Don't miss your chance to bag a Black Friday MacBook deal from $649", "source": "Business Insider" },
    { "title": "The Best Black Friday Mac Deals", "source": "MacRumors" }
  ]
}
```

## How to use it

1. Add **search terms** (Google's operators work: `"exact phrase"`, `OR`, `-word`,
   `site:reuters.com`), and/or pick **topics**.
2. Pick an **edition** (country and language) and a **time period** or date range.
3. Click **Start**. Each article is one row.

## Run it as a news alert

Turn on **Only articles new since this search last ran**, save the input as a task, and schedule
it hourly or daily in **Schedules**. Each run returns only articles it hasn't delivered before,
so you never pay twice. Send them to Slack, email or Google Sheets from the task's
**Integrations** tab.

## Why this one

- **Real article URLs, included in the price.** Google's feeds only give redirect links; this
  Actor decodes every one to the publisher's own URL. Others charge extra for this.
- **More than 100 results.** Google stops at 100 per search. With a date range, a search that
  hits 100 is split into smaller date windows automatically: 400 articles about "tesla" in one
  test run.
- **Half the price** of the most used Google News Actors.
- **Topics and top stories** for any edition, plus any topic link copied from news.google.com.
- **Related coverage:** topic stories include the other outlets covering the same story.
- **Only-new mode** for alerts, built in.

## Pricing

**$1.00 per 1,000 articles** on Apify's Free plan, real URLs included, with store discounts on
paid plans, plus Apify's standard run-start fee. Proxy and compute costs are included.
**Maximum articles** is a hard cap, and Apify's maximum cost per run also works: if your limit is
reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `queries` | Searches, with Google's operators. |
| `topics` | `TOP`, `WORLD`, `NATION`, `BUSINESS`, `TECHNOLOGY`, `ENTERTAINMENT`, `SPORTS`, `SCIENCE`, `HEALTH`. |
| `topicUrls` | Topic or section links copied from news.google.com. |
| `edition` | Country and language, e.g. `US:en`, `GB:en`, `DE:de`, `BR:pt-419`, `JP:ja`. |
| `timeframe` | `any`, `1h`, `1d`, `7d`, `30d` or `1y` (searches). |
| `dateFrom` / `dateTo` | Date range for searches (`YYYY-MM-DD`). |
| `maxArticlesPerQuery` | Cap per search or topic (default 100; more with a date range). |
| `decodeUrls` | Real article URLs (default on). |
| `onlyNewArticles` / `monitorName` | Only articles this search hasn't delivered before. |
| `maxResults` | Hard cap on articles for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `title` | Headline (without the " - Publisher" Google adds) |
| `source`, `sourceUrl` | Publisher and its website |
| `publishedAt` | Publish time (UTC) |
| `url` | The real article URL |
| `googleNewsUrl` | Google's link to the article |
| `query`, `position`, `edition` | Which search or topic found it, its rank, and the edition |
| `relatedArticles` | Other coverage of the same story (topic feeds) |

## Examples

**Every article about a company this month**
```json
{ "queries": ["\"Nvidia\""], "dateFrom": "2026-11-01", "dateTo": "2026-11-30", "maxArticlesPerQuery": 2000 }
```

**Hourly brand alert from Reuters and Bloomberg**
```json
{ "queries": ["acme corp site:reuters.com OR site:bloomberg.com"], "timeframe": "1d", "onlyNewArticles": true }
```

**Today's business and technology headlines in Germany**
```json
{ "topics": ["BUSINESS", "TECHNOLOGY"], "edition": "DE:de" }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-news": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-news-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http google-news "https://mcp.apify.com?tools=viridian_layout_ea2/google-news-scraper"
```

Then ask, for example: *"Find this week's news about electric vehicle tariffs and summarize
what each major outlet says, with links."*

## Notes

- Not affiliated with or endorsed by Google. It reads Google News' public feeds.
- It returns headlines, publishers, times and links, not full article text. Publishers' sites
  have their own terms.
- Topic feeds hold the stories Google shows right now (usually 30 to 70); searches go back
  further.
