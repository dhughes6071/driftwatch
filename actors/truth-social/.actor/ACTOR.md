# Truth Social Scraper

Get **posts ("truths") and profiles from any Truth Social account** as clean JSON, CSV or Excel.
Every post comes with its **text, date, likes, retruths, replies, up and down votes, photos and
videos, link previews, hashtags, mentions and quotes**, and retruths name the **original author**.
Each account adds a **profile row** with followers, following, post count, bio, website and join
date. Filter by **date**, include or skip **replies** and **retruths**. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Journalists and researchers:** a complete, timestamped archive of what an account posted.
- **Traders and analysts:** posts that move markets, with engagement, as soon as they appear.
- **Media monitoring and PR:** track politicians, officials and brands on Truth Social.
- **Academics and data scientists:** datasets for text, sentiment and network analysis.

**A real result** (a post from @realDonaldTrump):

```json
{
  "dataType": "post",
  "postId": "117695614932536229",
  "url": "https://truthsocial.com/@realDonaldTrump/117695614932536229",
  "createdAt": "2026-11-28T19:02:41.836Z",
  "author": "realDonaldTrump",
  "authorName": "Donald J. Trump",
  "isRetruth": false,
  "text": "FoxNews and The Wall Street Journal never use Super Intelligence (SI). They go out of their way to use Artificial Intelligence (AI), but that’s OK, because Super Intelligence will always win out over Artificial Intelligence. It is a far more accurate name — It’s SUPER, not Artificial! President DONALD J. TRUMP",
  "language": "en",
  "isReply": false,
  "replies": 882,
  "retruths": 1761,
  "likes": 6942,
  "upvotes": 6942,
  "downvotes": 0,
  "hashtags": [],
  "mentions": [],
  "media": [],
  "followers": 13211437
}
```

**And a profile row:**

```json
{
  "dataType": "profile",
  "username": "WhiteHouse",
  "displayName": "The White House",
  "url": "https://truthsocial.com/@WhiteHouse",
  "bio": "The Golden Age of America Begins Right Now.",
  "followers": 4207318,
  "following": 8,
  "posts": 3658,
  "verified": true,
  "website": "wh.gov",
  "location": "Washington, DC",
  "createdAt": "2024-12-20T18:10:00.666Z",
  "lastPostAt": "2026-11-27"
}
```

## How to use it

1. Add **profiles**: usernames (`realDonaldTrump`, `@WhiteHouse`) or profile links
   (`https://truthsocial.com/@DonaldJTrumpJr`).
2. Set **max posts per profile** (newest first), and optionally **posted after** a date.
3. Choose whether to keep **replies**, **retruths**, and **profile rows**.
4. Click **Start**. For a live feed, schedule it every hour with **posted after** set to a recent
   date.

## Why this one

- **Every engagement number:** likes, retruths, replies, upvotes and downvotes on each post.
- **Retruths and quotes resolved:** the original author and link are filled in.
- **Text and HTML:** clean text for analysis, the original HTML when you need links intact.
- **Fast:** 1,500 posts from three accounts in about 45 seconds in our cloud tests.

## Pricing

| Event | Price |
|---|---|
| Post | **$2.00 per 1,000 posts** |
| Profile | **$2.00 per 1,000 profiles** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum results** is a hard cap, and Apify's maximum cost per run also works: if
your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `profiles` | Usernames or profile links, one per line. |
| `maxPostsPerProfile` | Newest posts per account (default 100). |
| `postedAfter` | Only posts on or after this date. |
| `includeReplies` | Also collect the account's replies (default off). |
| `includeRetruths` | Keep posts the account shared from others (default on). |
| `onlyWithMedia` | Only posts with photos or videos. |
| `includeProfiles` | Add one profile row per account (default on). |
| `maxResults` | Hard cap on rows for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `dataType` | `post` or `profile` |
| `postId`, `url`, `createdAt`, `editedAt`, `text`, `html`, `language` | The post |
| `author`, `authorName`, `followers` | Who posted it |
| `isRetruth`, `originalAuthor`, `originalUrl`, `quoteOf`, `isReply`, `inReplyToId`, `pinned` | Retruths, quotes, replies |
| `likes`, `retruths`, `replies`, `upvotes`, `downvotes` | Engagement |
| `media` (`type`, `url`, `preview`), `linkUrl`, `linkTitle`, `hashtags`, `mentions`, `sensitive` | Attachments |
| `profileId`, `username`, `displayName`, `bio`, `avatar`, `header`, `following`, `posts`, `verified`, `website`, `location`, `lastPostAt` | Profile rows |
| `scrapedAt` | When it was collected |

## Examples

**Everything an account posted since 1 November, replies included**
```json
{ "profiles": ["realDonaldTrump"], "postedAfter": "2026-11-01", "includeReplies": true, "maxPostsPerProfile": 5000 }
```

**Latest 50 original posts from several accounts**
```json
{ "profiles": ["WhiteHouse", "DonaldJTrumpJr", "https://truthsocial.com/@realDonaldTrump"], "maxPostsPerProfile": 50, "includeRetruths": false }
```

**Only posts with photos or videos**
```json
{ "profiles": ["WhiteHouse"], "onlyWithMedia": true, "maxPostsPerProfile": 200, "includeProfiles": false }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "truth-social": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/truth-social-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http truth-social "https://mcp.apify.com?tools=viridian_layout_ea2/truth-social-scraper"
```

Then ask, for example: *"Get this week's Truth Social posts from @realDonaldTrump and list the
ones that mention tariffs or specific companies, most liked first."*

## Notes

- Not affiliated with or endorsed by Truth Social or Trump Media & Technology Group. It reads
  public posts from public accounts, the same ones anyone sees without logging in.
- Truth Social search and trending need a login, so this Actor works from account names.
- Each page holds 20 posts. Pinned posts appear first whatever their date.
- Truth Social turns away datacenter IPs, so US residential IPs are used (included in the price).
  Refusals are retried from another IP, never solved.
