# Amazon Product Scraper

Get **Amazon products** as clean JSON, CSV or Excel from **search results, category pages, Best
Sellers lists and product pages** on **21 Amazon marketplaces** (US, UK, Germany, France, Italy,
Spain, Canada, Japan, India, Australia, Mexico, Brazil and more). Every row has the **price, list
price, rating, number of ratings, "bought in past month"**, badge and image. Turn on **full details**
to add the **seller, availability, delivery, Best Sellers rank, bullet points,
description, all images, variants and the full specs table**. Goes **past Amazon's ~7-page limit**
per search. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Sellers and brands:** track competitors' prices, discounts, ratings and sales rank.
- **Product research:** find what sells ("10K+ bought in past month") in any niche or Best Sellers
  category.
- **Price monitoring and deal sites:** daily prices and list prices across marketplaces.
- **Analysts and AI agents:** structured product data for reports, catalogs and RAG.

**A real result** (a search for "standing desk"; delivery text shortened):

```json
{
  "asin": "B0B41YH9B6",
  "title": "ErGear 48 X 24 Inch Height Adjustable Electric Standing Desk, Black",
  "url": "https://www.amazon.com/dp/B0B41YH9B6",
  "image": "https://m.media-amazon.com/images/I/71S7xXoPDPL.jpg",
  "price": 104.99,
  "priceText": "$104.99",
  "listPrice": 119.99,
  "currency": "USD",
  "rating": 4.5,
  "reviewsCount": 11830,
  "boughtPastMonth": 6000,
  "badge": null,
  "isSponsored": false,
  "delivery": "FREE delivery Mon, Nov 30. …",
  "position": 2,
  "searchQuery": "standing desk",
  "marketplace": "US"
}
```

With **full details**, the same row also gets fields like these (from a real product page,
shortened):

```json
{
  "brand": "JBL",
  "availability": "In Stock",
  "soldBy": "Amazon.com",
  "shipsFrom": "Amazon.com",
  "isAmazonsChoice": true,
  "bestSellersRank": [{ "rank": 50, "category": "Electronics" }, { "rank": 6, "category": "Earbud & In-Ear Headphones" }],
  "categories": ["Electronics", "Headphones, Earbuds & Accessories", "Headphones & Earbuds", "Earbud Headphones"],
  "features": ["JBL Deep Bass Sound: …", "…"],
  "images": ["https://m.media-amazon.com/images/I/41+1Csr1pSL._AC_SL1000_.jpg", "…"],
  "variants": [{ "asin": "B0BQPGJ9LQ", "values": { "Color": "White", "Style": "Earbuds" } }, "…"],
  "attributes": { "Model Number": "JBLVBEAMBLKAM", "Battery Average Life": "32 hours", "…": "…" }
}
```

## How to use it

1. Add **search keywords** (one per line), paste **Amazon links** (search, category, Best Sellers
   or product pages, any marketplace), or list **ASINs**.
2. Pick the **marketplace** for keywords and ASINs, and optionally **sort** and a **price range**.
3. Set **Maximum products per search or list**. Above Amazon's ~7 pages, the Actor continues
   through price ranges so you get more than Amazon shows for one search.
4. Turn on **Full product details** if you need seller, sales rank, specs and the rest.
5. Click **Start**.

## Why this one

- **21 marketplaces, local prices:** each marketplace is read from its own country, so prices,
  currency and availability are what local shoppers see.
- **More than Amazon shows:** searches continue through price ranges past the ~7-page limit.
- **Best Sellers, New Releases and Movers & Shakers** lists with their rank, all 100 per category
  (outside amazon.com, the 60 Amazon shows on the page unless full details are on).
- **"Bought in past month", list price and deal badges** on every search row.
- **Pay only for what you need:** search rows are cheap; full details cost extra only when you
  turn them on.

## Pricing

| Event | Price |
|---|---|
| Product (search or Best Sellers row) | **$1.00 per 1,000 products** |
| Product with full details, amazon.com | **$3.00 per 1,000 products** |
| Product with full details, other marketplaces | **$6.00 per 1,000 products** |

A product with details is charged once, at the details price (not both). Details outside
amazon.com cost more because each product page has to be loaded from a residential IP in that
country, which is what makes the prices and availability local. **Amazon often
blocks product pages**: in our December 2026 tests nearly half didn't open. When that happens, a
product from a search or Best Sellers list is charged only as a plain product row ($1.00 per 1,000),
and a product you asked for by ID or link is free. Both get a `detailsError` note. Plus
Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs are
included. **Maximum products in total** is a hard cap, and Apify's maximum cost per run also works:
if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `keywords` | Searches, one per line. |
| `startUrls` | Amazon search, category (`/b?node=…`), Best Sellers / New Releases / Movers & Shakers, or product links. |
| `asins` | Product IDs to fetch with full details. |
| `marketplace` | `US` (default), `UK`, `DE`, `FR`, `IT`, `ES`, `NL`, `BE`, `SE`, `PL`, `IE`, `CA`, `MX`, `BR`, `AU`, `JP`, `IN`, `SG`, `AE`, `SA`, `TR`. |
| `sort` | `featured`, `price-low`, `price-high`, `reviews`, `newest` or `bestsellers`. |
| `minPrice`, `maxPrice` | Price range in whole currency units. |
| `maxResultsPerSearch` | Cap per search or list (default 100). |
| `includeDetails` | Open each product page for the full details (default off). |
| `maxResults` | Hard cap on products for the run: your cost control. |
| `maxConcurrency` | Product pages loaded at once (default 10). |

## Output

| Field | Description |
|---|---|
| `asin`, `url`, `title`, `image` | The product |
| `price`, `priceText`, `listPrice`, `unitPrice`, `currency` | Prices |
| `rating`, `reviewsCount`, `boughtPastMonth` | Popularity |
| `badge`, `isSponsored`, `delivery`, `position`, `page` | Search placement |
| `rank`, `bestsellersCategory` | Best Sellers lists |
| `brand`, `authors`, `availability`, `inStock`, `soldBy`, `shipsFrom`, `sellerId` | With details: offer |
| `isAmazonsChoice`, `isBestSeller`, `coupon` | With details: reviews and badges |
| `categories`, `bestSellersRank` | With details: category path and sales ranks |
| `features`, `description`, `images`, `variants`, `variantAsins`, `attributes` | With details: content and specs |
| `source`, `searchQuery`, `marketplace`, `priceSlice`, `detailsError`, `scrapedAt` | Context |

## Examples

**Best-selling yoga mats, up to 500**
```json
{ "keywords": ["yoga mat"], "sort": "bestsellers", "maxResultsPerSearch": 500 }
```

**Top 100 in a Best Sellers category, with full details**
```json
{ "startUrls": ["https://www.amazon.com/Best-Sellers-Kitchen-Dining/zgbs/kitchen"], "includeDetails": true }
```

**Track prices of your own list of products in Germany**
```json
{ "asins": ["B0BQPNMXQV", "B06VWPCYFD"], "marketplace": "DE" }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "amazon": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/amazon-product-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http amazon "https://mcp.apify.com?tools=viridian_layout_ea2/amazon-product-scraper"
```

Then ask, for example: *"Find the 50 best-selling standing desks on Amazon under $200 and compare
their ratings and how many were bought last month."*

## Notes

- Not affiliated with or endorsed by Amazon. It reads public product pages, the same ones anyone
  sees without logging in.
- Amazon sometimes shows a bot check. The Actor never solves it; it asks again from another IP, and
  marks products it still can't open with a `detailsError` note (see **Pricing**).
- **Sometimes Amazon blocks a whole search**, and the run ends as failed with no products. You are
  not charged for any products then, only Apify's small run-start fee. Running it again often works.
- Customer review texts need an Amazon login and are not included; star ratings and
  rating counts are.
- Prices are what Amazon shows a visitor from that country at that moment; some products show
  no price on search pages ("see options") and get one with full details.
