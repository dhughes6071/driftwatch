# YouTube Comments Scraper

Get **YouTube comments and replies in bulk** as clean JSON, CSV or Excel: comment text, author
and channel, like count, reply count, when it was posted, and whether it is **pinned, hearted
by the creator or edited**. Paste video or Shorts links, whole **channels** (`@handle`),
**playlists**, or **search terms**. Top comments or newest first, with an optional keyword
filter. No API key, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Brands and agencies:** see what viewers say about your videos, products and competitors.
- **Creators:** find questions and video ideas in your own comment sections.
- **Researchers and AI projects:** collect comments for sentiment analysis, topic modelling or
  LLM summaries.
- **Lead generation:** find people asking for a product or service under relevant videos.

**A real result** (Steve Jobs' Stanford address, newest first):

```json
{
  "videoId": "UF8uR6Z6KLc",
  "videoTitle": "Steve Jobs' 2005 Stanford Commencement Address",
  "commentId": "Ugy6ycGy9gof6rS48kR4AaABAg",
  "text": "Stay angry stay foolish,..carries the day...",
  "author": "@amonymwiti7645",
  "authorChannelId": "UCZQrM2VxEZfUNtFeCJ4zb2A",
  "likeCount": 0,
  "replyCount": 1,
  "publishedTimeText": "6 days ago",
  "isEdited": false,
  "isPinned": false,
  "isHearted": false,
  "isReply": false,
  "parentCommentId": null,
  "commentUrl": "https://www.youtube.com/watch?v=UF8uR6Z6KLc&lc=Ugy6ycGy9gof6rS48kR4AaABAg"
}
```

## How to use it

1. Under **YouTube links**, add videos, Shorts, `@handles`, channel or playlist links, one per
   line. Or add **search terms**.
2. Set **Maximum comments per video**, and pick **Top comments** or **Newest first**.
3. Optionally turn on **replies** and add **keywords**.
4. Click **Start**. Each comment (and reply) is one row.

## Why this one

- **A quarter of the price** of the most popular YouTube comments Actor.
- **Every input in one box:** videos, Shorts, channels, @handles, playlists and searches,
  mixed in one run, with duplicate videos removed.
- **Replies done right:** each reply carries its `parentCommentId`, so threads can be rebuilt,
  with a per-comment cap so one viral thread doesn't eat your budget.
- **Creator signals:** pinned, hearted by the creator, written by the channel owner, verified
  author, edited.
- **Keyword filter:** only comments that mention your words are delivered and charged.
- **Fast:** YouTube's own data calls, no browser. 1,500 comments from 6 videos in about 25
  seconds in our tests.

## Pricing

**$0.50 per 1,000 comments** (replies count as comments) on Apify's Free plan, with store
discounts on paid plans, plus Apify's standard run-start fee. Proxy and compute costs are
included. **Maximum comments** is a hard cap, and Apify's maximum cost per run also works: if
your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `urls` | Video, Shorts, live, channel, @handle or playlist links, or bare video ids. |
| `searchQueries` | Comments from the top search results for each term. |
| `maxCommentsPerVideo` | Cap per video, replies included (default 100). |
| `sort` | `top` (default) or `newest`. |
| `includeReplies` / `maxRepliesPerComment` | Add replies, up to this many per comment (default 20). |
| `keywords` | Only comments that mention any of these words. |
| `maxVideosPerSource` | Cap per channel, playlist or search (default 10). |
| `channelContent` | `videos` (default), `shorts`, `streams` or `all`. |
| `maxResults` | Hard cap on comments for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `videoId`, `videoTitle`, `videoUrl`, `source` | The video, and which of your inputs found it |
| `commentId`, `commentUrl` | The comment and a direct link to it |
| `text` | The comment |
| `author`, `authorChannelId`, `authorChannelUrl`, `authorAvatar` | Who wrote it |
| `authorIsVerified`, `authorIsChannelOwner` | Verified badge; written by the video's channel |
| `likeCount`, `likeCountText` | Likes (YouTube rounds large counts, e.g. `12K`) |
| `replyCount` | Number of replies |
| `publishedTimeText`, `isEdited` | When it was posted, as YouTube shows it ("6 days ago") |
| `isPinned`, `isHearted` | Pinned by the channel; hearted by the creator |
| `isReply`, `parentCommentId`, `replyLevel` | Thread structure |

## Examples

**The 500 newest comments on a video, with replies**
```json
{ "urls": ["https://www.youtube.com/watch?v=UF8uR6Z6KLc"], "sort": "newest", "maxCommentsPerVideo": 500, "includeReplies": true }
```

**Top comments on a channel's last 20 videos**
```json
{ "urls": ["@mkbhd"], "maxVideosPerSource": 20, "maxCommentsPerVideo": 200 }
```

**Comments that ask about price, under the top review videos for a product**
```json
{ "searchQueries": ["iphone 17 review"], "maxVideosPerSource": 10, "maxCommentsPerVideo": 1000, "keywords": ["price", "worth it", "expensive"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "youtube-comments": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-comments-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http youtube-comments "https://mcp.apify.com?tools=viridian_layout_ea2/youtube-comments-scraper"
```

Then ask, for example: *"Get the 300 newest comments on my latest video and group the
questions people ask."*

## Notes

- Not affiliated with or endorsed by YouTube or Google. It reads the same public comments as
  youtube.com.
- YouTube shows comment ages ("6 days ago"), not exact dates, and rounds large like counts.
- Videos with comments turned off (for example videos made for kids) return no rows and cost
  nothing.
- Author names and channels are what YouTube shows publicly. Use them in line with the privacy
  laws that apply to you.
