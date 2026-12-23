# Kleinanzeigen Scraper

Get **classified ads from Kleinanzeigen.de** (formerly eBay Kleinanzeigen) as clean JSON, CSV or
Excel, by **keywords or any Kleinanzeigen search link** (category, city, radius, filters). Every
ad comes with **title, price as a number, VB / negotiable, free ("Zu verschenken"), postcode and
city, date, shipping, direct buy, private or commercial seller, shop name and photo**. Turn on
**ad details** for the **full description, attributes (condition, brand, size…), all photos,
seller rating badges and member-since date**. Goes **past Kleinanzeigen's 50-page limit**
automatically. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Resellers and flippers:** underpriced items the minute they're listed, with price and city.
- **Price research:** what used bikes, phones, car parts or furniture really sell for, by region.
- **Dealers and shops:** watch competitors' listings and commercial sellers in your category.
- **Market and academic research:** large datasets of German second-hand prices.

**A real result** (keyword `sofa`, with ad details; description shortened):

```json
{
  "adId": "3585203046",
  "url": "https://www.kleinanzeigen.de/s-anzeige/graue-sofa/3585203046-88-6425",
  "title": "Graue Sofa",
  "price": 1500,
  "priceText": "1.500 €",
  "negotiable": false,
  "free": false,
  "zip": "81549",
  "city": "Ramersdorf-Perlach",
  "region": "München - Ramersdorf-Perlach",
  "postedAt": "2026-11-28T23:52",
  "isTopAd": false,
  "shippingPossible": true,
  "directBuy": true,
  "sellerType": "private",
  "imageCount": 3,
  "fullDescription": "Hallo ich verkaufe meine Couch und zudem auch ein einzelner Sofa in der Farbe grau …",
  "attributes": { "Art": "Sofas & Sitzgarnituren", "Farbe": "Grau", "Zustand": "Neu", "Material": "Stoff" },
  "sellerBadges": ["NA JA Zufriedenheit"],
  "sellerSince": "31.12.2025",
  "images": [
    "https://img.kleinanzeigen.de/api/v1/prod-ads/images/18/183d167c-36e9-4d8b-b610-43272d0739fd?rule=$_59.AUTO",
    "…"
  ]
}
```

## How to use it

1. Add **keywords** (`iphone 15`, `fahrrad`, `sofa`…), one search per line. Or paste
   **Kleinanzeigen search links**: open kleinanzeigen.de, pick a category, city, radius and
   filters, and copy the address. **Ad links** work too.
2. Optionally set a **price range**, keep only **private** or **commercial** sellers, or skip
   **top ads**.
3. Turn on **ad details** for the full description, attributes, all photos and seller info.
4. Click **Start**.

## Why this one

- **No 50-page wall:** Kleinanzeigen shows at most 50 pages (about 1,250 ads) per search. The
  Actor keeps going through price ranges and removes duplicates; 2,000 bike ads from one category
  in our cloud test.
- **Prices as numbers**, with VB, free and the original text kept.
- **Private vs commercial** on every ad, with the shop name and link.
- **Cheap list mode:** ads from search pages only, when you don't need descriptions.

## Pricing

| Event | Price |
|---|---|
| Ad (from search pages) | **$1.00 per 1,000 ads** |
| Ad with details (full description, attributes, all photos, seller) | **$2.50 per 1,000 ads** |

An ad with details is charged once, at that price (not both). If an ad's page fails, it is charged as
a plain ad, or free if you gave its link, with a `detailsError` note. Plus Apify's standard run-start
fee. Paid Apify plans get store discounts. Proxy and compute costs are included. **Maximum ads in
total** is a hard cap, and Apify's maximum cost per run also works: if your limit is reached
mid-run, the Actor stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `keywords` | Searches, one per line. |
| `startUrls` | Kleinanzeigen search links (keep their category, city and filters) or ad links. |
| `minPrice`, `maxPrice` | Price range in euros. |
| `sellerType` | `any`, `private` or `commercial`. |
| `skipTopAds` | Leave out paid top ads. |
| `maxAdsPerSearch` | Cap per search (default 250). |
| `includeDetails` | Open each ad for the full description, attributes, photos and seller (default off). |
| `maxResults` | Hard cap on ads for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `adId`, `url`, `title`, `description` | The ad (short description from the search page) |
| `price`, `priceText`, `negotiable`, `free` | Price |
| `zip`, `city`, `location`, `region` | Where |
| `postedAt`, `isTopAd`, `shippingPossible`, `directBuy` | Listing |
| `sellerType`, `shopName`, `shopUrl` | Seller |
| `image`, `imageCount` | Main photo |
| `fullDescription`, `attributes`, `features`, `images`, `sellerName`, `sellerKind`, `sellerBadges`, `sellerSince`, `isReserved` | With ad details |
| `searchQuery`, `page`, `priceSlice`, `position`, `detailsError`, `scrapedAt` | Context |

## Examples

**iPhones under 500 € from private sellers**
```json
{ "keywords": ["iphone 15"], "maxPrice": 500, "sellerType": "private" }
```

**Every bike in a category, with full details**
```json
{ "startUrls": ["https://www.kleinanzeigen.de/s-fahrraeder/c217"], "maxAdsPerSearch": 2000, "includeDetails": true }
```

**Shops selling a PlayStation 5 for 200–400 €**
```json
{ "keywords": ["playstation 5"], "minPrice": 200, "maxPrice": 400, "sellerType": "commercial" }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "kleinanzeigen": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/kleinanzeigen-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http kleinanzeigen "https://mcp.apify.com?tools=viridian_layout_ea2/kleinanzeigen-scraper"
```

Then ask, for example: *"Find used road bikes under 600 € on Kleinanzeigen in Berlin and show the
median price and the five cheapest with shipping."*

## Notes

- Not affiliated with or endorsed by Kleinanzeigen. It reads public search and ad pages, the same
  ones anyone sees without logging in. It never collects phone numbers or contacts sellers.
- `postedAt` is German local time. Top ads have no date on the search page and `isTopAd` is true.
- Kleinanzeigen refuses datacenter IPs, so German residential IPs are used (included in the
  price). Bot checks are retried from another IP, never solved.
