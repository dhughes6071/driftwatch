# App Store Scraper

Get **Apple App Store apps as data**, in clean JSON, CSV or Excel: name, developer, **price**,
**rating and number of ratings**, category, version and last update, size, languages, content
rating, description, screenshots, icon and links. From **App Store searches**, **top charts**
(free, paid and grossing, any category, any country), single apps, or a **developer's whole
catalog**. Uses Apple's own public feeds. No coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **App marketers and ASO teams:** see who ranks for your keywords and who tops your category.
- **Investors and analysts:** track the top-grossing charts by country and category.
- **Product teams:** compare competitors' ratings, prices, update frequency and languages.
- **Lead generation:** list developers in a category, with their websites.

**A real result** (top grossing, Finance, US; long fields shortened):

```json
{
  "appId": "1205990992",
  "name": "TradingView: Track All Markets",
  "developer": "TradingView",
  "website": "https://www.tradingview.com/about/",
  "url": "https://apps.apple.com/us/app/tradingview-track-all-markets/id1205990992",
  "chart": "top-grossing",
  "category": "finance",
  "rank": 1,
  "country": "us",
  "price": 0,
  "formattedPrice": "Free",
  "rating": 4.83,
  "ratingCount": 429143,
  "genre": "Finance",
  "contentRating": "17+",
  "version": "2.144.1",
  "updatedDate": "2026-11-17T22:28:30Z",
  "releaseDate": "2017-04-24T11:29:54Z",
  "sizeBytes": 204762112,
  "languages": ["AR", "EN", "FR", "DE", "HE"],
  "description": "In a nutshell, we're where the world charts, chats and trades markets…"
}
```

## How to use it

Use any mix of these in one run:

1. **Search terms**, as you'd type them in the App Store.
2. **Top charts** (free, paid, grossing; iPhone or iPad; new apps) and **categories**.
3. **Apps or developers:** App Store links or ids; a developer link returns all their apps.

Add **countries** (each one is read separately), then click **Start**. Each app is one row.

## Why this one

- **Every way in, one Actor:** search, charts by category, single apps and developer catalogs,
  across many countries in one run.
- **Full details on every row,** charts included: price, ratings, version history dates, size,
  languages, screenshots, website. Some Actors return only names for charts, or charge extra
  for details.
- **Filters:** minimum rating, minimum number of ratings, free apps only. Apps left out are free.
- **Fast and reliable:** Apple's own public feeds. 500 apps in about 30 seconds in our tests.

## Pricing

**$0.30 per 1,000 apps** on Apify's Free plan, full details included, with store discounts on
paid plans, plus Apify's standard run-start fee. **Maximum apps** is a hard cap, and Apify's
maximum cost per run also works: if your limit is reached mid-run, the Actor stops cleanly and
keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `searchTerms` | App Store searches (up to 200 apps each). Charts give up to 100. |
| `charts` | `top-free`, `top-paid`, `top-grossing`, the `-ipad` versions, `new-free`, `new-paid`. |
| `categories` | Chart categories, e.g. `all`, `games`, `finance`, `health-fitness`, `productivity`. |
| `apps` | App links or ids; developer links for whole catalogs. |
| `countries` | 2-letter codes (default `us`). |
| `maxResultsPerQuery` | Cap per search (up to 200) or chart (up to 100). |
| `minRating`, `minRatingCount`, `onlyFree` | Filters. |
| `maxResults` | Hard cap on apps for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `appId`, `bundleId`, `name`, `url`, `icon` | The app |
| `developer`, `developerId`, `developerUrl`, `sellerName`, `website` | Who makes it |
| `price`, `currency`, `formattedPrice` | Price in the country's store |
| `rating`, `ratingCount`, `ratingCurrentVersion`, `ratingCountCurrentVersion` | Ratings |
| `genre`, `genres`, `contentRating` | Category and age rating |
| `version`, `releaseNotes`, `releaseDate`, `updatedDate` | Versions and dates |
| `sizeBytes`, `minimumOsVersion`, `languages`, `supportsIpad`, `isGameCenterEnabled` | Technical details |
| `description`, `screenshots`, `ipadScreenshots` | Store listing |
| `source`, `query`, `chart`, `category`, `chartTitle`, `rank`, `country` | Where it was found |

## Examples

**Top 100 grossing games in the US, UK and Japan**
```json
{ "charts": ["top-grossing"], "categories": ["games"], "countries": ["us", "gb", "jp"], "maxResultsPerQuery": 200 }
```

**Who ranks for "habit tracker", with at least 1,000 ratings**
```json
{ "searchTerms": ["habit tracker"], "minRatingCount": 1000 }
```

**Every app from two developers**
```json
{ "apps": ["https://apps.apple.com/us/developer/meta-platforms-inc/id284882218", "https://apps.apple.com/us/developer/google-llc/id281956209"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "app-store": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/app-store-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http app-store "https://mcp.apify.com?tools=viridian_layout_ea2/app-store-scraper"
```

Then ask, for example: *"Which apps are in the top 50 grossing Finance chart in Germany but not
in the US?"*

## Notes

- Not affiliated with or endorsed by Apple. It reads Apple's public App Store feeds.
- For the reviews of these apps, see our App Store Reviews Scraper.
- Charts are Apple's current lists; run it on a schedule to track rank changes over time.
