# Telegram Channel Scraper

Get **posts from public Telegram channels** as clean JSON, CSV or Excel: text, date and time,
**views**, **reactions** (and paid Stars), links, hashtags, photos, videos, link previews,
author signature, forwards and replies. Plus **channel details**: title, description,
**subscribers** and media counts. Search inside channels, stop at a date, and read many
channels in one run. No login, no phone number, no API keys.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Researchers and journalists:** archive and analyse what news, crypto or political channels
  post, with exact times and view counts.
- **Marketers:** measure channel reach and engagement before buying ads in them.
- **Monitoring and alerts:** watch channels for posts that mention your brand or keywords.
- **AI projects:** collect clean, dated text from public channels.

**A real result** (a post from `@bbcrussian`; long text shortened):

```json
{
  "type": "post",
  "postId": 101852,
  "channel": "bbcrussian",
  "url": "https://t.me/bbcrussian/101852",
  "date": "2026-11-26T11:14:31.000Z",
  "text": "Морской импорт топлива в Россию в ноябре сократился примерно на 10%…",
  "views": 39800,
  "edited": true,
  "links": ["https://bit.ly/bbcrussian", "https://www.youtube.com/@bbcnewsrussian"],
  "channelTitle": "BBC News | Русская служба",
  "channelSubscribers": 389000
}
```

And a channel row:

```json
{ "type": "channel", "username": "durov", "title": "Pavel Durov", "description": "Founder/CEO/Owner of Telegram…", "subscribers": 9850000, "photos": 106, "videos": 47, "links": 204, "verified": true }
```

## How to use it

1. Add **public channels**: `https://t.me/durov`, `t.me/s/telegram` or `@bbcrussian`.
2. Set **Maximum posts per channel** (newest first), and optionally **Only posts after** a date
   or **Search inside the channels**.
3. Turn on **Add a row per channel** for subscriber counts, or **Only channel info** to check
   many channels quickly.
4. Click **Start**.

## Why this one

- **No login or phone number:** it reads Telegram's own public channel preview, the same page
  anyone sees at t.me/s/channel.
- **Engagement on every post:** views, reactions and paid Stars.
- **Deep history:** pages back through a channel's archive (thousands of posts), stopping at your
  date.
- **Search inside channels** with Telegram's own search.
- **Cheap and fast:** 290 posts from three channels in about 13 seconds in our tests.

## Pricing

| Event | Price |
|---|---|
| Post | **$0.30 per 1,000 posts** |
| Channel row | **$1.00 per 1,000 channels** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum rows** is a hard cap, and Apify's maximum cost per run also works: if your
limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `channels` | Public channel links or @usernames. |
| `maxPostsPerChannel` | Cap per channel, newest first (default 100). |
| `postsAfter` | Stop at posts older than this date. |
| `searchInChannel` | Only posts matching these words. |
| `includeChannelInfo` | Add a row per channel. |
| `onlyChannelInfo` | Only channel rows, no posts. |
| `maxResults` | Hard cap on rows for the run: your cost control. |

## Output

Posts (`type: "post"`):

| Field | Description |
|---|---|
| `postId`, `channel`, `url` | The post |
| `date`, `edited` | When it was posted, and whether it was edited |
| `text`, `links`, `hashtags` | The text, links in it, and hashtags |
| `views`, `reactions`, `paidStars` | Engagement |
| `photos`, `videoThumbnails`, `hasVideo`, `hasDocument`, `hasPoll`, `linkPreview` | Media |
| `authorSignature`, `forwardedFrom`, `replyToUrl` | Signature, forward source, replied-to post |
| `channelTitle`, `channelSubscribers`, `searchTerm` | Context |

Channels (`type: "channel"`): `username`, `url`, `title`, `description`, `subscribers`, `photos`,
`videos`, `files`, `links`, `verified`, `avatarUrl`.

## Examples

**Everything a channel posted this month**
```json
{ "channels": ["@bbcrussian"], "postsAfter": "2026-11-01", "maxPostsPerChannel": 5000 }
```

**Subscriber counts for a list of channels**
```json
{ "channels": ["durov", "telegram", "bbcrussian"], "onlyChannelInfo": true }
```

**Posts that mention a keyword**
```json
{ "channels": ["@telegram"], "searchInChannel": "stars", "maxPostsPerChannel": 200 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "telegram": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/telegram-channel-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http telegram "https://mcp.apify.com?tools=viridian_layout_ea2/telegram-channel-scraper"
```

Then ask, for example: *"Summarize what @durov posted in the last three months and which posts
got the most views."*

## Notes

- Not affiliated with or endorsed by Telegram. It reads the public web preview of public
  channels; private channels, groups and chats are not readable.
- Telegram shows rounded view counts (for example 2.14M).
- Some channels turn off their web preview; those are reported and skipped.
