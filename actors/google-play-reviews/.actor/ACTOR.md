# Google Play Reviews Scraper

Get **Google Play reviews for any Android app** as clean JSON, CSV or Excel: star rating, review
text, date, app version, thumbs-up count and **the developer's reply**, with the reviewer's name
and picture. Filter by stars, date or keyword; sort by newest, most relevant or rating. Paste a
Play Store link or a package name (`com.spotify.music`). No coding, no Google account.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Product and app teams:** read every new 1- and 2-star review, grouped by app version.
- **Competitor research:** see what users love and hate about rival apps.
- **Customer support:** check which reviews still have no developer reply.
- **AI and analytics:** feed reviews into sentiment analysis, topic clustering or an LLM.

**A real result** (Spotify, newest first):

```json
{
  "store": "googlePlay",
  "appId": "com.spotify.music",
  "appTitle": "Spotify: Music and Podcasts",
  "reviewId": "2d086848-45c3-4cc8-9ce4-0efaf1acbd77",
  "userName": "BINDU Shibu",
  "rating": 2,
  "text": "ads r annoying",
  "date": "2026-11-26T13:42:47.000Z",
  "appVersion": "9.2.2.2593",
  "thumbsUp": 0,
  "replyText": "Hi. Thanks for sharing this. We hear you and we'll pass your feedback along to the Ads team…",
  "replyDate": "2026-11-26T16:02:46.000Z",
  "language": "en",
  "reviewUrl": "https://play.google.com/store/apps/details?id=com.spotify.music&hl=en&reviewId=2d086848-…"
}
```

## How to use it

1. Under **Apps**, add Play Store links or package names, one per line.
2. Pick the **review language** (`en`, `es`, `de`…), the sort order and how many reviews per app.
3. Optionally filter by stars, a start date or keywords.
4. Click **Start**. Each review is one row.

## Run it on a schedule

Turn on **Only reviews new since this search last ran**, save the input as a task, and schedule
it daily in **Schedules**. Each run returns only reviews it hasn't delivered before, so you see
every new review once and never pay twice. Send them to Slack, email or Google Sheets from the
task's **Integrations** tab.

## Why this one

- **Fast and cheap.** It uses the Play Store's own data calls, 150 reviews per request, no
  browser: 2,400 reviews from two apps took about 15 seconds in our tests.
- **Developer replies included**, with their dates.
- **Filters that save money:** stars (filtered by Google, so you only pay for what you want),
  start date (the run stops at older reviews), and keywords.
- **Only-new mode** for monitoring, built in.
- **App details on request:** rating, rating count, star histogram, installs, price, genre,
  version and last update.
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
| `apps` | Play Store links or package names. |
| `language` | Review language, e.g. `en`, `es`, `pt-BR`. |
| `countries` | Store country for the app's name and details (default `us`). |
| `sort` | `newest` (default), `relevant` or `rating`. |
| `maxReviewsPerApp` | Cap per app (default 500). |
| `stars` | Only these ratings, e.g. `["1","2"]`. |
| `reviewsSince` | Only reviews from this date on. |
| `keywords` | Only reviews that mention any of these words. |
| `includeAppDetails` | Adds one app row per app. |
| `onlyNewReviews` / `monitorName` | Only reviews this search hasn't delivered before. |
| `maxResults` | Hard cap on reviews for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `appId`, `appTitle` | The app |
| `reviewId`, `reviewUrl` | The review and a link to it |
| `userName`, `userImage` | The reviewer's public name and picture |
| `rating` | 1 to 5 stars |
| `text`, `date`, `appVersion` | The review, when it was written, and the app version used |
| `thumbsUp` | How many people found it helpful |
| `replyText`, `replyDate` | The developer's reply, if any |
| `language`, `country` | Which reviews were read |

App rows (`type: "app"`) have `title`, `developer`, `rating`, `ratingCount`, `reviewCount`,
`histogram`, `installs`, `minInstalls`, `price`, `genre`, `contentRating`, `updated`, `released`,
`icon`, `summary`, `description` and `url`.

## Examples

**Every 1- and 2-star review of the last 30 days**
```json
{ "apps": ["com.duolingo"], "stars": ["1", "2"], "reviewsSince": "2026-10-28", "maxReviewsPerApp": 5000 }
```

**Daily feed of new reviews for three apps**
```json
{ "apps": ["com.spotify.music", "com.pandora.android", "com.soundcloud.android"], "onlyNewReviews": true, "maxReviewsPerApp": 2000 }
```

**Spanish reviews that mention crashes**
```json
{ "apps": ["com.whatsapp"], "language": "es", "keywords": ["error", "se cierra", "crash"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-play-reviews": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-play-reviews-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http google-play-reviews "https://mcp.apify.com?tools=viridian_layout_ea2/google-play-reviews-scraper"
```

Then ask, for example: *"Get the newest 300 Google Play reviews of com.duolingo and summarize the top 5 complaints by app version."*

## Notes

- Not affiliated with or endorsed by Google. It reads the same public reviews as play.google.com.
- Google Play groups reviews by language; reviews in other languages need their own run.
- Reviewer names and pictures are what Google shows publicly. Use them in line with the privacy
  laws that apply to you.
