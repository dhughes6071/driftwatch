# Pinterest Scraper

Get **Pinterest pins and profiles** as clean JSON, CSV or Excel. Pins from **searches**,
**boards** and **profiles**: title, description, **outbound link and its domain**, product name,
full-size image, date created, reactions, pinner and board. Profiles: **followers, monthly
views**, pin and board counts, website and verified domain. No login, no API key, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **E-commerce and dropshipping:** see which products and shops get pinned for any niche (every
  pin's outbound link and domain).
- **Content and SEO teams:** find the recipes, posts and pages Pinterest users save most in your
  topic.
- **Influencer marketing:** compare creators by followers and monthly views.
- **Designers and AI projects:** collect full-size images with titles and alt text.

**A real result** (a pin from a board):

```json
{
  "type": "pin",
  "url": "https://www.pinterest.com/pin/e1_AfqPShxPkNnLvn_CKt1-qlvrwWUmNsIKn-RT31xygJvAGSf6Waw/",
  "title": "Halloween Spider Web Layered Bean Dip",
  "description": "A round layered dip is topped with guacamole, shredded cheese, tomatoes, olives…",
  "link": "https://bestfriendsforfrosting.com/spider-web-bean-dip/",
  "domain": "bestfriendsforfrosting.com",
  "imageUrl": "https://i.pinimg.com/originals/42/f8/34/42f834047f5dfb7c8c021613c942061c.jpg",
  "createdAt": "2026-08-03T01:05:33.000Z",
  "pinnerUsername": "bestfriendsforfrosting",
  "boardName": "#LetsCelebrate Pin Party"
}
```

And a profile:

```json
{ "type": "profile", "username": "marthastewart", "name": "Martha Stewart", "followers": 1867855, "following": 321, "pins": 105785, "boards": 174, "monthlyViews": 10000001, "website": "http://marthastewart.com", "domainVerified": true }
```

## How to use it

1. Add **search terms**, and/or **profile and board links** (or usernames).
2. Set **Maximum pins per search, board or profile**.
3. Optionally keep **only pins with an outbound link**, or add each profile's own pins.
4. Click **Start**. Each pin and each profile is one row (`type` says which).

## Why this one

- **Searches, boards and profiles in one run,** with duplicates removed.
- **Outbound links on every pin that has one:** the shop, blog or recipe the pin points to, plus
  its domain, ready for product and traffic research.
- **Profile stats:** followers, monthly views, pins, boards, website and verified domain.
- **Filters that save money:** only pins with a link, skip ads. Pins left out are free.
- **Fast:** Pinterest's own public data calls, no browser. 450 pins in about a minute in our
  tests.

## Pricing

| Event | Price |
|---|---|
| Pin | **$0.50 per 1,000 pins** |
| Profile | **$1.00 per 1,000 profiles** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum rows** is a hard cap, and Apify's maximum cost per run also works: if your
limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `searchQueries` | Pinterest searches. |
| `urls` | Profile links or usernames, and board links. |
| `maxPinsPerSource` | Cap per search, board or profile (default 100). |
| `includeProfilePins` | Add the pins each profile created. |
| `onlyWithLink` | Only pins with an outbound link. |
| `skipPromoted` | Leave out ads (default on). |
| `maxResults` | Hard cap on rows for the run: your cost control. |

## Output

Pins (`type: "pin"`):

| Field | Description |
|---|---|
| `pinId`, `url` | The pin and its link |
| `title`, `description`, `altText`, `productName` | What the pin shows |
| `link`, `domain` | Where the pin points |
| `imageUrl`, `imageWidth`, `imageHeight`, `dominantColor`, `isVideo` | The image |
| `createdAt`, `reactions`, `isPromoted` | Date, reactions, ad flag |
| `pinnerUsername`, `pinnerName`, `pinnerFollowers` | Who pinned it |
| `boardName`, `boardUrl`, `boardPins` | The board it's on |
| `source`, `rank` | Which input found it, and its position |

Profiles (`type: "profile"`): `username`, `url`, `name`, `about`, `followers`, `following`,
`pins`, `boards`, `monthlyViews`, `website`, `domain`, `domainVerified`, `country`, `imageUrl`,
`isVerifiedMerchant`.

## Examples

**Products people pin for a niche (pins with a shop link)**
```json
{ "searchQueries": ["boho bedroom decor"], "maxPinsPerSource": 500, "onlyWithLink": true }
```

**Stats for a list of creators**
```json
{ "urls": ["marthastewart", "https://www.pinterest.com/bhg/"] }
```

**Every pin on a board**
```json
{ "urls": ["https://www.pinterest.com/marthastewart/letscelebrate-pin-party/"], "maxPinsPerSource": 2000 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "pinterest": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/pinterest-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http pinterest "https://mcp.apify.com?tools=viridian_layout_ea2/pinterest-scraper"
```

Then ask, for example: *"Which websites get pinned most for 'meal prep ideas'? Give me the top 20
domains."*

## Notes

- Not affiliated with or endorsed by Pinterest. It reads the same public pages logged-out
  visitors see.
- Pinterest shows logged-out visitors scrambled pin ids (`e1_…`); the pin links work normally.
- Pinterest doesn't show save counts to logged-out visitors; `reactions` is the public reaction
  count. `monthlyViews` above 10 million shows as 10000001 (Pinterest's "10M+").
- Use profile and image data in line with Pinterest's terms and the laws that apply to you.
