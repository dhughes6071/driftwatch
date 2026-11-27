# YouTube Scraper

Get **YouTube videos and channels as data**, in clean JSON, CSV or Excel: title, **exact upload
date**, **exact view and like counts**, comment count, duration, tags, hashtags, description and
thumbnail, plus the channel's name, handle, **subscriber count** and verified badge. Paste video
or Shorts links, whole **channels** (`@handle`), **playlists**, or **search terms** with YouTube's
own search filters. No API key, no quota, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Marketers and agencies:** track competitors' channels and find the videos that perform.
- **Influencer and sponsorship teams:** compare creators by subscribers, views and engagement.
- **Content creators:** research what works in a niche before you film.
- **Analysts and AI projects:** build datasets of videos, channels and topics.

**A real result** (from `@mkbhd`):

```json
{
  "videoId": "ESABTN4VtrA",
  "url": "https://www.youtube.com/watch?v=ESABTN4VtrA",
  "title": "iPhone Duo Review: First Generation Fun!",
  "publishedDate": "2026-10-21",
  "viewCount": 13840466,
  "likeCount": 209678,
  "commentCount": 15000,
  "commentCountText": "15K",
  "durationSeconds": 1744,
  "duration": "29:04",
  "isShort": false,
  "channelName": "Marques Brownlee",
  "channelHandle": "@mkbhd",
  "channelId": "UCBJycsmduvYEL83R_U4JriQ",
  "channelSubscribers": 21500000,
  "channelVerified": true,
  "description": "What it's actually like to use the first folding iPhone - Duo…",
  "tags": ["iPhone Duo", "iPhone duo review"],
  "thumbnailUrl": "https://i.ytimg.com/vi/ESABTN4VtrA/hqdefault.jpg"
}
```

## How to use it

1. Under **YouTube links**, add videos, Shorts, `@handles`, channel or playlist links, one per
   line. Or add **search terms**.
2. Set **Maximum videos per channel, playlist or search**.
3. Optionally pick a channel tab (videos, Shorts, live streams), search filters, or a
   **Published after** date.
4. Click **Start**. Each video is one row.

## Run it on a schedule

Add the channels you follow, set **Published after** to a recent date, save the input as a task
and schedule it daily in **Schedules**. Send new videos to Slack, email or Google Sheets from the
task's **Integrations** tab.

## Why this one

- **A quarter of the price** of the most popular YouTube Scraper, with the details it charges
  extra for (exact dates) included.
- **Exact numbers:** views and likes to the last digit, and the exact upload date, not
  "3 weeks ago".
- **Channel stats on every row:** subscribers, handle and verified badge.
- **Every input in one box:** videos, Shorts, channels, @handles, playlists and searches,
  mixed in one run, with duplicates removed.
- **YouTube's search filters:** sort by date, views or rating; upload date (hour to year);
  length.
- **Fast:** YouTube's own data calls, no browser. About 300 videos in 3 minutes in our tests.
- **Pay only for videos delivered.** Unavailable videos and videos older than your date are free.

## Pricing

**$1.00 per 1,000 videos** on Apify's Free plan, with store discounts on paid plans, plus Apify's
standard run-start fee. Proxy and compute costs are included. **Maximum videos** is a hard cap,
and Apify's maximum cost per run also works: if your limit is reached mid-run, the Actor stops
cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `urls` | Video, Shorts, live, channel, @handle or playlist links, or bare video ids. |
| `searchQueries` | YouTube searches. |
| `maxVideosPerSource` | Cap per channel, playlist or search (default 50). |
| `channelContent` | `videos` (default), `shorts`, `streams` or `all`. |
| `searchSort` | `relevance` (default), `date`, `views` or `rating`. |
| `uploadDate` | `any`, `hour`, `today`, `week`, `month` or `year`. |
| `videoLength` | `any`, `under4`, `4to20` or `over20` (minutes). |
| `publishedAfter` | Only videos uploaded on or after this date. |
| `maxResults` | Hard cap on videos for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `videoId`, `url`, `title` | The video |
| `publishedDate`, `publishedTimeText` | Upload date (`YYYY-MM-DD`), and the age YouTube shows in lists |
| `viewCount`, `likeCount` | Exact counts (`likeCount` is empty when the owner hides likes) |
| `commentCount`, `commentCountText` | Comments (YouTube rounds large counts, e.g. `15K`) |
| `durationSeconds`, `duration` | Length |
| `isShort`, `isLive` | Short or live stream |
| `description`, `hashtags`, `tags` | Full description, its #hashtags, and the video's tags |
| `thumbnailUrl` | Thumbnail image |
| `channelName`, `channelHandle`, `channelId`, `channelUrl` | The channel |
| `channelSubscribers`, `channelSubscribersText`, `channelVerified` | Subscribers (rounded by YouTube) and badge |
| `source` | Which of your inputs found it |

## Examples

**A channel's videos from the last 3 months**
```json
{ "urls": ["@mkbhd"], "publishedAfter": "2026-09-01", "maxVideosPerSource": 200 }
```

**This week's most viewed videos for a topic**
```json
{ "searchQueries": ["air fryer recipes"], "searchSort": "views", "uploadDate": "week", "maxVideosPerSource": 50 }
```

**Shorts from several creators**
```json
{ "urls": ["@mkbhd", "@MrBeast", "@veritasium"], "channelContent": "shorts", "maxVideosPerSource": 30 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "youtube-scraper": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-video-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http youtube-scraper "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-video-scraper"
```

Then ask, for example: *"Which of @veritasium's last 30 videos got the most likes per view?"*

## Notes

- Not affiliated with or endorsed by YouTube or Google. It reads the same public pages as
  youtube.com, with no login.
- Private, removed and members-only videos can't be read; they are skipped and not charged.
- For comments or transcripts of the same videos, see our YouTube Comments Scraper and
  YouTube Transcript Scraper.
