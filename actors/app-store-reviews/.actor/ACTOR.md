# App Store Reviews Scraper

Get **Apple App Store reviews for any iPhone or iPad app** as clean JSON, CSV or Excel: star
rating, review title and text, date, app version and votes, from **any country's App Store**.
Filter by stars, date or keyword. Paste an App Store link or the app id (`324684580`). No coding,
no Apple account.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Product and app teams:** read every new low-star review, grouped by app version.
- **Competitor research:** see what users say about rival apps, country by country.
- **Localization teams:** compare reviews across the US, UK, Germany, Japan and more.
- **AI and analytics:** feed reviews into sentiment analysis, topic clustering or an LLM.

**A real result** (Spotify, US App Store, newest first):

```json
{
  "store": "appStore",
  "appId": "324684580",
  "appTitle": "Spotify: Music and Podcasts",
  "country": "us",
  "reviewId": "14835023523",
  "userName": "maebunni",
  "rating": 1,
  "title": "annoying",
  "text": "too many ads , cant even enjoy music because of them.",
  "date": "2026-11-26T00:53:27.000Z",
  "appVersion": "9.2.2",
  "thumbsUp": 0,
  "reviewUrl": "https://apps.apple.com/us/app/id324684580?see-all=reviews"
}
```

## How to use it

1. Under **Apps**, add App Store links or app ids, one per line.
2. Add **countries** (`us`, `gb`, `de`…): each country's store has its own reviews.
3. Optionally filter by stars, a start date or keywords.
4. Click **Start**. Each review is one row.

## Run it on a schedule

Turn on **Only reviews new since this search last ran**, save the input as a task, and schedule
it daily in **Schedules**. Each run returns only reviews it hasn't delivered before, so you see
every new review once and never pay twice. Send them to Slack, email or Google Sheets from the
task's **Integrations** tab.

## Why this one

- **Many countries in one run**, each review tagged with its country.
- **Fast and cheap.** It reads Apple's own review feed, no browser: 2,000 reviews from two apps
  in two countries took about 15 seconds in our tests.
- **Filters:** stars, start date (the run stops at older reviews) and keywords.
- **Only-new mode** for monitoring, built in.
- **App details on request:** rating, rating count, price, genre, version and release dates.
- **Pay only for reviews delivered.**

## Pricing

| Event | Price |
|---|---|
| Review | **$0.10 per 1,000 reviews** |
| App row (only with "Add a row with app details") | **$0.50 per 1,000 apps** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute
costs are included. **Maximum reviews** is a hard cap, and Apify's maximum cost per run also
works: if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered
so far.

## Input

| Field | What it does |
|---|---|
| `apps` | App Store links or app ids. |
| `countries` | 2-letter country codes (default `us`). |
| `sort` | `newest` (default) or `helpful`. |
| `maxReviewsPerApp` | Cap per app, across countries (default 500). |
| `stars` | Only these ratings, e.g. `["1","2"]`. |
| `reviewsSince` | Only reviews from this date on. |
| `keywords` | Only reviews that mention any of these words. |
| `includeAppDetails` | Adds one app row per app. |
| `onlyNewReviews` / `monitorName` | Only reviews this search hasn't delivered before. |
| `maxResults` | Hard cap on reviews for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `appId`, `appTitle`, `country` | The app and the country's store |
| `reviewId`, `reviewUrl` | The review and a link to the app's reviews |
| `userName` | The reviewer's public nickname |
| `rating` | 1 to 5 stars |
| `title`, `text`, `date`, `appVersion` | The review, when it was written, and the app version |
| `thumbsUp` | Apple's vote total for the review |

App rows (`type: "app"`) have `title`, `developer`, `rating`, `ratingCount`, `price`, `currency`,
`genre`, `contentRating`, `version`, `updated`, `released`, `icon`, `description` and `url`.

## Examples

**Every 1- and 2-star review in the US and UK since 1 November**
```json
{ "apps": ["570060128"], "countries": ["us", "gb"], "stars": ["1", "2"], "reviewsSince": "2026-11-01" }
```

**Daily feed of new reviews for three apps**
```json
{ "apps": ["324684580", "284035177", "336353151"], "onlyNewReviews": true }
```

**Reviews that mention a subscription or refund, five countries**
```json
{ "apps": ["https://apps.apple.com/us/app/duolingo-language-lessons/id570060128"], "countries": ["us", "gb", "ca", "au", "ie"], "keywords": ["subscription", "refund", "charged"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "app-store-reviews": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/app-store-reviews-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http app-store-reviews "https://mcp.apify.com?tools=viridian_layout_ea2/app-store-reviews-scraper"
```

Then ask, for example: *"Get the newest App Store reviews of app 570060128 in the US and UK and tell me what changed in the last version."*

## Notes

- Not affiliated with or endorsed by Apple. It reads Apple's public customer-review feed.
- Apple's feed shows the **newest 500 reviews per country** (and the 500 most helpful). For
  more, add countries or run it on a schedule with only-new mode to build a full history.
- Apple's feed has no developer replies.
