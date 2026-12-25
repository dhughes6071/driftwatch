# Vinted Scraper

Get **Vinted listings** as clean JSON, CSV or Excel from **23 Vinted country sites** (France,
Germany, UK, Italy, Spain, Netherlands, Belgium, Poland, Lithuania, Czechia, Austria, Portugal,
Sweden, Denmark, Finland, Romania, Hungary, Croatia, Greece, Ireland, the US and more). Search by
keywords or paste Vinted links with your own filters, and get **title, brand, size, condition,
price, price with the buyer fee, favourites, photos and seller**. Goes **past Vinted's
960-results limit**. Turn on **item details** to add the **description, colour, category, upload
time, reserved/sold status and the seller's name, rating and reviews**. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Resellers:** find underpriced items and track what sells, by brand, size and condition.
- **Brands and analysts:** second-hand prices and volumes for your brand across Europe.
- **Deal alerts and apps:** a daily feed of new listings for a search, newest first.
- **Price comparison:** the same search across countries, in local currency.

**A real result** (search "levis" on vinted.co.uk):

```json
{
  "id": "10660610968",
  "url": "https://www.vinted.co.uk/items/10660610968-womans-denim-look-shirt-levis",
  "title": "Womans denim look shirt Levis",
  "brand": "Levi's",
  "size": "L / UK 16-18",
  "condition": "Good",
  "price": 2,
  "currency": "GBP",
  "totalPrice": 2.8,
  "serviceFee": 0.8,
  "favourites": 8,
  "isPromoted": false,
  "sellerId": "112215821",
  "image": "https://images1.vinted.net/t/02_00702_b1NRGaiR6LVyBL1JcRX58YG2/f800/67a79cd5.webp?s=182a3a84be31e4be9718d7d4d798131c65402e62",
  "country": "UK",
  "searchQuery": "levis"
}
```

With **item details**, the same row also gets fields like these (from a real listing on
vinted.fr, translated fields stay in the site's language):

```json
{
  "description": "Jogging Nike \nAccro voir photo",
  "color": "Gris",
  "category": "Hommes Survêtements",
  "uploaded": "Il y a 2 heures",
  "isReserved": false,
  "isClosed": false,
  "canBuy": true,
  "sellerName": "mo-tisma",
  "sellerRating": 4.7,
  "sellerReviews": 72,
  "sellerBadges": ["ACTIVE_LISTER", "SPEEDY_SHIPPING"],
  "photos": ["https://images1.vinted.net/…/f800/….webp", "…"]
}
```

## How to use it

1. Add **searches** (one per line) and pick the **country**, or paste **Vinted links** from any
   country site: set up brand, size, category and colour filters on Vinted, then copy the link.
2. Optionally **sort** (newest first is great for alerts), set a **price range** and
   **conditions**.
3. Set **Maximum items per search**. Above 960 the Actor continues through price ranges.
4. Turn on **item details** if you need descriptions and seller ratings.
5. Click **Start**.

## Why this one

- **More than Vinted shows:** in our tests, 2,000 items for each of "nike" (France), "adidas"
  (Germany) and "levis" (UK), where Vinted stops at 960.
- **All 23 country sites**, each read from its own country so prices and availability are local.
- **Price with the buyer fee** and favourites on every row.
- **Fast:** 6,000 listings in 80 seconds in our tests.

## Pricing

| Event | Price |
|---|---|
| Item (search result) | **$1.00 per 1,000 items** |
| Item with details | **$4.00 per 1,000 items** |

An item with details is charged once, at the details price (not both). An item from a
search whose page fails is charged as a plain search result, and an item link whose page fails is
free; both get a `detailsError` note. Plus Apify's standard run-start fee. Paid Apify plans
get store discounts. Residential proxy and compute costs are included. **Maximum items in total**
is a hard cap, and Apify's maximum cost per run also works: if your limit is reached mid-run, the
Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `searches` | Searches, one per line. |
| `startUrls` | Vinted catalog links (keep their own filters) or item links, any country. |
| `country` | Site for the searches: `FR` (default), `DE`, `UK`, `IT`, `ES`, `NL`, `BE`, `PL`, `LT`, `CZ`, `SK`, `AT`, `LU`, `PT`, `SE`, `DK`, `FI`, `RO`, `HU`, `HR`, `GR`, `IE`, `US`. |
| `sort` | `relevance`, `newest`, `priceLow`, `priceHigh`. |
| `minPrice`, `maxPrice` | Price range in the site's currency. |
| `conditions` | `newWithTags`, `newWithoutTags`, `veryGood`, `good`, `satisfactory`. |
| `maxItemsPerSearch` | Cap per search (default 500). |
| `includeDetails` | Open each item page (default off). |
| `maxResults` | Hard cap on items for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `id`, `url`, `title`, `brand`, `size`, `condition` | The listing |
| `price`, `currency`, `totalPrice`, `serviceFee` | Price, and price with the buyer protection fee |
| `favourites`, `isPromoted`, `position`, `page`, `priceSlice` | Search placement |
| `sellerId`, `sellerIsBusiness`, `image`, `photos` | Seller and photos |
| `description`, `color`, `category`, `uploaded` | With details |
| `isReserved`, `isClosed`, `canBuy` | With details: availability |
| `sellerName`, `sellerRating`, `sellerReviews`, `sellerBadges` | With details: the seller |
| `country`, `searchQuery`, `detailsError`, `scrapedAt` | Context |

## Examples

**Newest Nike listings in France under €30, new or very good**
```json
{ "searches": ["nike"], "country": "FR", "sort": "newest", "maxPrice": 30, "conditions": ["newWithTags", "newWithoutTags", "veryGood"] }
```

**A search you set up on Vinted, with descriptions**
```json
{ "startUrls": ["https://www.vinted.co.uk/catalog?search_text=levis%20501&order=newest_first"], "includeDetails": true, "maxItemsPerSearch": 200 }
```

**Same search in three countries**
```json
{ "startUrls": ["https://www.vinted.fr/catalog?search_text=carhartt", "https://www.vinted.de/catalog?search_text=carhartt", "https://www.vinted.it/catalog?search_text=carhartt"] }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "vinted": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/vinted-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http vinted "https://mcp.apify.com?tools=viridian_layout_ea2/vinted-scraper"
```

Then ask, for example: *"Find Carhartt jackets on Vinted France and Germany under €40 and tell
me which country is cheaper on average."*

## Notes

- Not affiliated with or endorsed by Vinted. It reads Vinted's public search and item pages, the
  same ones anyone sees without logging in.
- Vinted sometimes shows a bot check. The Actor never solves it; it asks again from another IP.
- Condition, colour and category come in the site's language.
- Promoted listings appear in searches like on Vinted and are marked `isPromoted`.
