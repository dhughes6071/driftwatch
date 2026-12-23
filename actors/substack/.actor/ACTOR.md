# Substack Scraper — Posts, Comments, Full Text & Newsletters

Get **posts from any Substack newsletter** as clean JSON, CSV or Excel, including newsletters on
**custom domains**: title, subtitle, date, authors, tags, **likes, comments, restacks**, word count,
paid or free, cover image and preview. Turn on **full post text** for the complete text and HTML
of free posts (and the public preview of paid ones), and **comments** for every comment and reply.
You can also **find newsletters** by keyword or from Substack's **category leaderboards** (top
paid newsletters in Technology, Finance, Politics…). No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Writers and growth teams:** see which posts, topics and formats get the most likes and
  comments in your niche.
- **Marketers and sponsors:** find the top newsletters in a category to partner with or advertise in.
- **Researchers and AI builders:** full newsletter archives as clean text for analysis and RAG.
- **Monitoring:** new posts and reader comments from the newsletters you follow.

**A real result** (from Noahpinion; text shortened):

```json
{
  "dataType": "post",
  "postId": 220058014,
  "title": "A Nobel for New Keynesian macro, at last!",
  "subtitle": "It’s about time.",
  "url": "https://www.noahpinion.blog/p/a-nobel-for-new-keynesian-macro-at",
  "publishedAt": "2026-10-13T05:28:43.757Z",
  "audience": "everyone",
  "isPaid": false,
  "type": "newsletter",
  "authors": ["Noah Smith"],
  "wordCount": 2753,
  "likes": 453,
  "comments": 20,
  "restacks": 52,
  "text": "Image via The Nobel Prize\n\nI have a Google Doc with a long list of posts I’ve been meaning to write. …",
  "publication": "https://noahpinion.substack.com"
}
```

A comment on that post:

```json
{
  "dataType": "comment",
  "commentId": 359697984,
  "postId": 220058014,
  "parentId": null,
  "depth": 0,
  "author": "John Hall",
  "body": "I feel like the “immaculate” disinflation is something that a lot of reasonable people disagree about",
  "likes": 26,
  "replies": 1,
  "date": "2026-10-13T05:47:38.273Z"
}
```

## How to use it

1. Add **newsletters**: a subdomain (`lenny`), a substack.com address, or a custom domain
   (`https://www.lennysnewsletter.com`). Or paste **post links**.
2. Or **find newsletters** by keyword or **category** (and tick "also get posts" to read them).
3. Set **maximum posts per newsletter** and, optionally, **posted after**.
4. Turn on **full post text** and/or **comments** if you need them.
5. Click **Start**. Every row has a `dataType` (post, comment, publication).

## Why this one

- **Custom domains work** (lennysnewsletter.com, noahpinion.blog…), not just *.substack.com.
- **Whole archives:** pages through every post, newest first, with a date cut-off.
- **Comments with their thread structure** (`parentId`, `depth`).
- **Find newsletters** by topic or from Substack's top-paid leaderboards.
- **Fast:** 600 rows in 9 seconds; 50 full posts with 2,500 comments in about 10 seconds in our
  tests.

## Pricing

| Event | Price |
|---|---|
| Post (metadata and preview) | **$0.80 per 1,000 posts** |
| Post with full text | **$1.50 per 1,000 posts** |
| Comment | **$0.30 per 1,000 comments** |
| Newsletter (from search or leaderboard) | **$1.00 per 1,000 newsletters** |

A post with full text is charged once, at that price (not both). Plus Apify's standard run-start
fee. Paid Apify plans get store discounts. Proxy and compute costs are included. **Maximum rows in
total** is a hard cap, and Apify's maximum cost per run also works: if your limit is reached
mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `publications` | Newsletters: subdomain, substack.com URL or custom domain. |
| `postUrls` | Individual post links (…/p/…). |
| `searchQueries` | Find newsletters by topic or name. |
| `categories` | Leaderboards: `technology`, `business`, `finance`, `us-politics`, `world-politics`, `culture`, `science`, `health`, `news`, `crypto`, `sports`, `food`, `music`, `fiction`… |
| `maxPublicationsPerSearch` | Newsletters per keyword or category (default 50). |
| `scrapeFoundPublications` | Also read posts of the newsletters found. |
| `maxPostsPerPublication` | Newest posts per newsletter (default 50). |
| `postedAfter` | Only posts after this date. |
| `includeContent` | Full text and HTML of each post. |
| `includeComments`, `maxCommentsPerPost` | Comments and replies per post. |
| `maxResults` | Hard cap on rows for the run: your cost control. |

## Output

| Row type | Fields |
|---|---|
| `post` | `postId`, `title`, `subtitle`, `url`, `slug`, `publishedAt`, `audience`, `isPaid`, `type`, `authors`, `section`, `tags`, `wordCount`, `likes`, `comments`, `restacks`, `coverImage`, `podcastUrl`, `podcastDuration`, `previewText`, `publication` |
| `post` with full text | the above plus `text` and `html` |
| `comment` | `commentId`, `postId`, `parentId`, `depth`, `author`, `authorHandle`, `body`, `likes`, `replies`, `date`, `edited`, `postTitle`, `postUrl` |
| `publication` | `publicationId`, `name`, `url`, `subdomain`, `description`, `authorName`, `authorHandle`, `authorBio`, `logo`, `language`, `paidSubscriptions`, `subscribers`, `paidSubscribers` (Substack's ranges), `createdAt`, `firstPostDate`, `twitter` |

## Examples

**Every post of a newsletter since January, with full text**
```json
{ "publications": ["https://www.lennysnewsletter.com"], "maxPostsPerPublication": 1000, "postedAfter": "2026-01-01", "includeContent": true }
```

**Top 50 finance newsletters and their latest 10 posts each**
```json
{ "categories": ["finance"], "maxPublicationsPerSearch": 50, "scrapeFoundPublications": true, "maxPostsPerPublication": 10 }
```

**Comments on specific posts**
```json
{ "postUrls": ["https://www.noahpinion.blog/p/a-nobel-for-new-keynesian-macro-at"], "includeComments": true }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "substack": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/substack-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http substack "https://mcp.apify.com?tools=viridian_layout_ea2/substack-scraper"
```

Then ask, for example: *"Find the top 20 technology newsletters on Substack and tell me which
topics got the most likes in their posts this month."*

## Notes

- Not affiliated with or endorsed by Substack. It reads public newsletter pages and API answers,
  the same content anyone sees without logging in.
- Paid posts include only the free preview Substack shows to everyone; nothing behind the paywall.
- Subscriber numbers are the ranges Substack shows publicly ("Tens of thousands of paid
  subscribers"), not exact counts.
