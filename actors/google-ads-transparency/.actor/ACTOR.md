# Google Ads Transparency Scraper

See **every ad a company runs on Google** (Search, YouTube, Shopping, Maps and Play), straight
from Google's [Ads Transparency Center](https://adstransparency.google.com/). Type a brand name,
a website or an advertiser id, and get each ad's format, first and last shown dates, days
running, preview image and link, as clean JSON, CSV or Excel. No Google account, no cookies,
no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Marketers and agencies:** see exactly which ads a competitor is running right now, and how
  long each has been live (long-running ads are usually the winners).
- **Lead generation:** check a list of companies for who actually spends on Google Ads, and
  roughly how much (advertiser mode, one cheap row per company).
- **Brand protection:** find advertisers whose ads point to your website.
- **Creative research:** build swipe files of image and video ads for any niche.

**A real result** (hellofresh.com, US, with ad details on):

```json
{
  "query": "hellofresh.com",
  "advertiserId": "AR00930880903813529601",
  "advertiserName": "Grocery Delivery E-Services USA Inc.",
  "creativeId": "CR07501369633270661121",
  "format": "IMAGE",
  "firstShown": "2023-06-22T22:16:06.000Z",
  "lastShown": "2026-11-26T14:07:05.000Z",
  "daysShown": 1110,
  "domain": "hellofresh.com",
  "adUrl": "https://adstransparency.google.com/advertiser/AR00930880903813529601/creative/CR07501369633270661121?region=US",
  "previewUrl": "https://displayads-formats.googleusercontent.com/ads/preview/content.js?…",
  "variationCount": 5,
  "shownIn": [{ "country": "US", "countryId": 2840, "lastShownDate": "2026-11-26" }],
  "paidBy": "Grocery Delivery E-Services USA Inc."
}
```

## How to use it

1. Under **Brands, websites or advertisers**, add one per line: `nike.com`, `HelloFresh`,
   `AR16735076323512287233`, or a link copied from the Ads Transparency Center.
2. Pick a **country** (or leave it empty for all), and optionally a platform, format and dates.
3. Set **Maximum results** as your cost cap and click **Start**.

What each kind of query does:

| You enter | You get |
|---|---|
| A website (`nike.com`) | Every ad that points to that website, from any advertiser account |
| A brand name (`Nike`) | The ads of the best-matching advertiser accounts ("Nike, Inc." and so on) |
| An advertiser id (`AR…`) | That advertiser's ads |
| A Transparency Center link | That advertiser, website or single ad |

## Run it on a schedule

Turn on **Only ads new since this search last ran**, save the input as a task, and schedule it
daily or weekly in **Schedules**. Each run returns only ads it hasn't delivered before, so you
see competitors' new launches without paying twice. Send results to Slack, email, Google Sheets,
Zapier or Make from the task's **Integrations** tab.

## Why this one

- **Fast.** It uses the same JSON calls as Google's own site, with no browser. 2,000 ads take
  about 35 seconds.
- **Every input type in one box.** Brand names, websites, advertiser ids and links can be mixed.
- **All of Google's filters:** country (240+), platform (Search, YouTube, Shopping, Maps, Play),
  format (text, image, video) and a date window.
- **Advertiser mode** for lead lists: one row per advertiser with its ad-count range, country,
  verified status and whether it is advertising now.
- **Ad details on request:** every A/B variation, every country the ad ran in with its last
  date there, and who paid for it.
- **Ad text on request:** the headline, description, display URL and sitelinks of ads Google
  keeps as text, ready for copy research.
- **No duplicates.** Each ad is returned once per run, even if two queries reach it.
- **Pay only for results.** Proxy and compute costs are included in the price.

## Pricing

| Event | Price |
|---|---|
| Ad | **$1.00 per 1,000 ads** |
| Ad details (only with "Add ad details") | **+$1.00 per 1,000 ads** |
| Ad text (only with "Add ad text", only ads where text was found) | **+$2.00 per 1,000 ads** |
| Advertiser row (advertiser mode) | **$2.00 per 1,000 advertisers** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. **Maximum results** is
a hard cap, and Apify's maximum cost per run also works: if your limit is reached mid-run, the
Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `queries` | Brand names, websites, advertiser ids or Transparency Center links, mixed freely. |
| `region` | Country code (`US`, `GB`, `DE`…) or name. Empty = all countries. |
| `platform` | `ALL`, `SEARCH`, `YOUTUBE`, `SHOPPING`, `MAPS` or `PLAY`. |
| `adFormat` | `ALL`, `TEXT`, `IMAGE` or `VIDEO`. |
| `shownFrom` / `shownUntil` | Date window, `YYYY-MM-DD`. Google keeps about 12 months. |
| `resultType` | `ads` (one row per ad) or `advertisers` (one row per advertiser). |
| `maxAdsPerAdvertiser` | Cap per advertiser or website. Newest ads first. |
| `maxAdvertisersPerName` | How many matching advertiser accounts to use for a brand name (default 3). |
| `maxResults` | Hard cap on rows for the whole run: your cost control. |
| `includeDetails` | Adds variations, countries and payer (one extra request per ad). |
| `includeAdText` | Adds the ad's words where Google keeps them as text (one extra request per ad that has a preview). |
| `onlyNewAds` / `monitorName` | Only ads this search hasn't delivered before. |

## Output

| Field | Description |
|---|---|
| `advertiserId` / `advertiserName` | Google's advertiser account id and verified name |
| `creativeId` | The ad's id |
| `format` | `TEXT`, `IMAGE` or `VIDEO` |
| `firstShown` / `lastShown` / `daysShown` | When the ad first and last ran, and on how many days |
| `domain` | The website the ad points to |
| `imageUrl` | Direct image of the ad, where Google provides one |
| `previewUrl` | Google's preview of the ad, for text and video ads |
| `adUrl` | The ad's page on the Ads Transparency Center |
| `query` / `targetType` | Which of your queries found it |
| `variationCount` / `variationPreviewUrls` | With details: every version of the ad |
| `shownIn` | With details: each country it ran in, with its last date there |
| `paidBy` | With details: who paid for the ad |
| `adHeadline` / `adDescription` / `adDisplayUrl` | With ad text: the ad's words |
| `adExtras` | With ad text: sitelinks and other extra lines |
| `googleReviewSummary` | With ad text: Google's own AI summary of reviews, when the ad shows one |

In advertiser mode each row has `advertiserName`, `advertiserCountry`, `verified`, `adCountMin` /
`adCountMax`, `runsAdsNow`, `latestAdShown` and `advertiserUrl`.

## Examples

**A competitor's YouTube video ads from the last 3 months**
```json
{ "queries": ["nike.com"], "region": "US", "platform": "YOUTUBE", "adFormat": "VIDEO", "shownFrom": "2026-09-01" }
```

**Which of these companies run Google Ads? (advertiser mode)**
```json
{ "queries": ["HelloFresh", "Blue Apron", "Factor"], "resultType": "advertisers", "region": "US" }
```

**Weekly feed of a competitor's new ads**
```json
{ "queries": ["hellofresh.com"], "region": "US", "onlyNewAds": true, "maxResults": 500 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-ads-transparency": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-ads-transparency-scraper"
    }
  }
}
```

The first time it connects, a browser window opens so you can sign in to Apify. In Claude
Code, run this once:

```bash
claude mcp add --transport http google-ads-transparency "https://mcp.apify.com?tools=viridian_layout_ea2/google-ads-transparency-scraper"
```

Then ask, for example: *"What video ads has HelloFresh run on YouTube in the US this month?
Make a table with dates and links."*

## Notes

- This Actor only reads what Google publishes on its public Ads Transparency Center. It is not
  affiliated with or endorsed by Google.
- Google reports ad counts as ranges (for example 8,000–9,000); the Actor passes them on as
  `adCountMin` / `adCountMax`.
- Text and video ads have no single image; use `previewUrl` or `adUrl` to see them.
- Google stores many text ads only as an image (`imageUrl`). Ad text can't be read from those,
  so in our tests about 1 in 5 text ads came back with words. You're only charged for ads
  where text was found.
- Google limits how often one IP can ask. The Actor spreads requests over Apify's residential
  proxies (included in the price) and slows down when Google pushes back.
