# YouTube Channel Scraper

Get **YouTube channel details** as clean JSON, CSV or Excel: name, @handle, **subscribers**,
**exact total views**, **video count**, join date, **country**, description, external links
(Instagram, X, websites), **contact emails written in the channel's description**, avatar,
banner and verified badge. Paste channel links or @handles, or **find channels by search** and
filter by subscriber count. Optional stats from each channel's latest videos. No API key, no
login, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Influencer marketing and brands:** find creators in a niche and size, with their links and
  public contact emails.
- **Agencies and sponsorship teams:** vet channels by subscribers, total views and recent video
  performance.
- **Researchers and analysts:** track channel growth and compare creators across countries.

**A real result** (`@mkbhd`, with recent-video stats; long fields shortened):

```json
{
  "channelId": "UCBJycsmduvYEL83R_U4JriQ",
  "name": "Marques Brownlee",
  "handle": "@mkbhd",
  "url": "https://www.youtube.com/@mkbhd",
  "subscribers": 21500000,
  "totalViews": 5924745915,
  "videoCount": 1869,
  "joinedDate": "2008-03-21",
  "country": "United States",
  "description": "MKBHD: Quality Tech Videos | YouTuber | Geek | Consumer Electronics…",
  "emails": ["business@mkbhd.com"],
  "hasHiddenBusinessEmail": true,
  "links": [{ "title": "Twitter", "url": "https://twitter.com/MKBHD" }, { "title": "Instagram", "url": "https://instagram.com/MKBHD" }],
  "verified": true,
  "latestVideoPublished": "1 day ago",
  "recentVideosAvgViews": 8840000
}
```

## How to use it

1. Add **channels** (links, @handles or ids), and/or **search terms** to find channels.
2. Optionally set **minimum and maximum subscribers**, or **only channels with a public email**.
3. Turn on **recent video stats** if you want each channel's latest video and average views.
4. Click **Start**. Each channel is one row.

## Why this one

- **Contact details done honestly:** emails the creator wrote in their public description, plus
  a flag when YouTube holds a business email behind sign-in. No logins, no tricks.
- **Exact numbers:** total views to the last digit, video count and join date from the
  channel's About panel.
- **Find creators by niche and size:** channel search plus subscriber filters. Channels left out
  are free.
- **Recent performance on request:** latest video and average views of the last 10.
- **Fast:** YouTube's own data calls, no browser. 33 channels with video stats in about 15
  seconds in our tests.

## Pricing

**$1.00 per 1,000 channels** on Apify's Free plan, emails and links included, with store discounts
on paid plans, plus Apify's standard run-start fee. Proxy and compute costs are included.
**Maximum channels** is a hard cap, and Apify's maximum cost per run also works: if your limit is
reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `channels` | Channel links, @handles or ids. |
| `searchQueries` | Find channels by search. |
| `maxChannelsPerSearch` | Cap per search (default 50). |
| `minSubscribers`, `maxSubscribers` | Size filters. |
| `onlyWithEmail` | Only channels with a public email in their description. |
| `includeRecentVideos` | Latest video and average views of the last 10. |
| `maxResults` | Hard cap on channels for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `channelId`, `name`, `handle`, `url` | The channel |
| `subscribers`, `subscribersText` | Subscribers (YouTube rounds large counts) |
| `totalViews`, `videoCount`, `joinedDate`, `country` | From the About panel |
| `description`, `emails`, `hasHiddenBusinessEmail` | Description, emails written in it, and whether a sign-in-only business email exists |
| `links` | External links: title and URL |
| `verified`, `keywords`, `isFamilySafe`, `avatarUrl`, `bannerUrl` | Profile details |
| `latestVideoTitle`, `latestVideoUrl`, `latestVideoPublished`, `recentVideosAvgViews` | With recent video stats on |
| `source` | Which of your inputs found it |

## Examples

**Fitness creators between 10K and 200K subscribers, with a public email**
```json
{ "searchQueries": ["home workout", "fitness coach"], "maxChannelsPerSearch": 200, "minSubscribers": 10000, "maxSubscribers": 200000, "onlyWithEmail": true }
```

**Details and recent performance for a list of channels**
```json
{ "channels": ["@mkbhd", "@veritasium", "@3blue1brown"], "includeRecentVideos": true }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "youtube-channels": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-channel-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http youtube-channels "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-channel-scraper"
```

Then ask, for example: *"Find 30 cooking channels with 20K to 100K subscribers and list the
ones that show a contact email."*

## Notes

- Not affiliated with or endorsed by YouTube or Google. It reads the same public channel pages
  as youtube.com, with no login.
- Emails come only from what creators publish in their description. Business emails that
  YouTube shows only after sign-in are not read; `hasHiddenBusinessEmail` just tells you one
  exists.
- Use contact details in line with the marketing and privacy laws that apply to you.
- For a channel's videos, comments or transcripts, see our YouTube Scraper, YouTube Comments
  Scraper and YouTube Transcript Scraper.
