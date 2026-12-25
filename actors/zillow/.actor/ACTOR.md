# Zillow Scraper

Get **Zillow homes for sale, for rent and recently sold** as clean JSON, CSV or Excel for **any
city, zip code, neighborhood, county or Zillow search link**. Every home comes with **price,
beds, baths, square feet, lot size, home type, Zestimate, rent Zestimate, tax assessed value,
price cuts, days on Zillow, broker** and photo. Gets **every home in the area**, not just
Zillow's first 20 pages. Turn on **property details** to add the **description, year built, HOA,
price history, all photos, home facts, MLS and listing contact**. No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Investors and wholesalers:** find price cuts, long days on market and homes priced under
  their Zestimate.
- **Agents and brokers:** market reports, comps and new listings by zip code.
- **Property managers and renters' tools:** rental prices and apartment buildings with phone
  numbers.
- **Analysts and AI agents:** clean housing data for dashboards, models and RAG.

**A real result** (Austin, TX, for sale):

```json
{
  "zpid": "89552252",
  "url": "https://www.zillow.com/homedetails/5001-McIntyre-Cir-Austin-TX-78734/89552252_zpid/",
  "address": "5001 McIntyre Cir, Austin, TX 78734",
  "latitude": 30.40758,
  "longitude": -97.917336,
  "status": "FOR_SALE",
  "homeType": "SINGLE_FAMILY",
  "price": 849000,
  "beds": 5,
  "baths": 5,
  "livingArea": 3951,
  "lotArea": 8637.948,
  "lotAreaUnit": "sqft",
  "zestimate": 825400,
  "rentZestimate": 7149,
  "taxAssessedValue": 782373,
  "priceChange": -50000,
  "priceReduction": "$50,000 (Sep 14)",
  "datePriceChanged": "2026-09-14",
  "daysOnZillow": 97,
  "brokerName": "Thomas Macatee, Broker",
  "image": "https://photos.zillowstatic.com/fp/e89d6fa31f830f397a4344dfb4b900de-p_e.jpg"
}
```

With **property details**, the same row also gets fields like these (from a real listing,
shortened):

```json
{
  "description": "Don't miss 5810 Vasey Blvd, a recently refreshed residence …",
  "yearBuilt": 2006,
  "monthlyHoaFee": 27,
  "pricePerSquareFoot": 128,
  "mlsId": "2963894",
  "mlsName": "Unlock MLS",
  "listingPhone": "(480) 462-5392",
  "brokerageName": "Opendoor Brokerage LLC",
  "neighborhood": "Hornsby Bend",
  "priceHistory": [{ "date": "2026-11-05", "price": 250000 }, { "date": "2026-10-22", "price": 260000 }, "…"],
  "openHouses": [{ "start": "2026-11-28 08:00:00", "end": "2026-11-28 19:00:00" }],
  "facts": { "bathroomsFull": 2, "hoaFeeTotal": "$81 quarterly", "garageParkingCapacity": 2, "…": "…" },
  "photos": ["https://photos.zillowstatic.com/fp/82f54ff4cba647cb68fc02fd1927cabf-cc_ft_1536.jpg", "…"],
  "highlights": ["Fresh interior paint throughout", "Exterior patio", "Accent backsplash"]
}
```

## How to use it

1. Type **locations** as you would on Zillow (`Austin, TX`, `78704`, `Brooklyn, NY`,
   `Travis County, TX`), or paste **Zillow search links** with your own map area and filters, or
   home links / **zpids**.
2. Pick **for sale, for rent or recently sold**, and optionally price, bedrooms, bathrooms, home
   types and how recently homes were listed (or sold).
3. Set **Maximum homes per search**. Set it high to get every home in the area.
4. Turn on **property details** if you need the description, price history, photos and contact.
5. Click **Start**.

## Why this one

- **Every home, not just 20 pages:** Zillow's list stops at about 820 homes. This Actor uses
  Zillow's map search and splits large areas into smaller ones: in our test it returned 4,634
  homes for Austin, TX, where Zillow showed 4,625, in 39 seconds.
- **For sale, for rent and sold** in one Actor, with Zillow's own filters.
- **Apartment buildings** for rent come as one row with the unit count, starting rent and the
  leasing office phone.
- **Cheap and fast:** 10,000 homes in under a minute in our tests.

## Pricing

| Event | Price |
|---|---|
| Home (search result) | **$1.00 per 1,000 homes** |
| Home with property details | **$2.00 per 1,000 homes** |

A home with details is charged once, at the details price (not both). A home from a
search whose page fails is charged as a plain search result, and a home link whose page fails is
free; both get a `detailsError` note. Plus Apify's standard run-start fee. Paid Apify plans get
store discounts. Residential proxy and compute costs are included. **Maximum homes in total** is a
hard cap, and Apify's maximum cost per run also works: if your limit is reached mid-run, the Actor
stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `locations` | Places as typed on Zillow: city, zip, neighborhood, county, state. |
| `startUrls` | Zillow search links (keep their own filters) or home pages. |
| `zpids` | Zillow property IDs to fetch with full details. |
| `listingType` | `forSale` (default), `forRent` or `sold`. |
| `minPrice`, `maxPrice` | Price in dollars (monthly rent for rentals). |
| `minBeds`, `minBaths` | Minimum bedrooms and bathrooms. |
| `homeTypes` | `house`, `townhouse`, `multiFamily`, `condo`, `land`, `apartment`, `manufactured`. |
| `daysOnZillow` | Listed (or sold) within `1`, `7`, `14`, `30`, `90` days or `6m`, `12m`, `24m`, `36m`. |
| `sort` | `relevance`, `newest`, `priceLow`, `priceHigh`, `bedrooms`, `bathrooms`, `size`, `lotSize`. |
| `maxItemsPerSearch` | Cap per search (default 500). |
| `includeDetails` | Open each property page (default off). |
| `maxResults` | Hard cap on homes for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `zpid`, `url`, `address`, `street`, `city`, `state`, `zipcode`, `latitude`, `longitude` | The home |
| `status`, `statusText`, `homeType`, `price`, `priceText` | Listing |
| `beds`, `baths`, `livingArea`, `lotArea`, `lotAreaUnit` | Size |
| `zestimate`, `rentZestimate`, `taxAssessedValue` | Values |
| `priceChange`, `priceReduction`, `datePriceChanged`, `dateSold`, `daysOnZillow` | History and timing |
| `brokerName`, `openHouse`, `flexText`, `image`, `has3DModel`, `hasVideo`, `isFeatured` | Listing extras |
| `isBuilding`, `buildingName`, `unitCount`, `minBeds`, `minBaths`, `minArea`, `phone` | Apartment buildings (rentals) |
| `description`, `yearBuilt`, `monthlyHoaFee`, `pricePerSquareFoot`, `lastSoldPrice` | With details |
| `mlsId`, `mlsName`, `listingAgent`, `listingPhone`, `brokerageName`, `neighborhood` | With details: listing source |
| `priceHistory` (when Zillow shows it, rarely on sold homes), `openHouses`, `facts`, `photos`, `highlights` | With details |
| `searchQuery`, `detailsError`, `scrapedAt` | Context |

## Examples

**Every home for sale in a city**
```json
{ "locations": ["Austin, TX"], "maxItemsPerSearch": 100000 }
```

**Rentals under $2,000 a month with 2+ bedrooms**
```json
{ "locations": ["78704", "Brooklyn, NY"], "listingType": "forRent", "maxPrice": 2000, "minBeds": 2 }
```

**Homes sold in the last 90 days, with full details**
```json
{ "locations": ["Travis County, TX"], "listingType": "sold", "daysOnZillow": "90", "includeDetails": true, "maxItemsPerSearch": 1000 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "zillow": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/zillow-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http zillow "https://mcp.apify.com?tools=viridian_layout_ea2/zillow-scraper"
```

Then ask, for example: *"Find 3-bedroom houses for sale in 78704 under $700,000 that had a price
cut, and rank them by price per square foot."*

## Notes

- Not affiliated with or endorsed by Zillow. It reads Zillow's public search and property pages,
  the same ones anyone sees without logging in.
- Zillow sometimes shows a bot check. The Actor never solves it; it asks again from another IP.
- Some states (for example Texas) don't disclose sale prices, so sold homes there often have no
  price.
- Apartment communities have no single property page, so they stay plain rows even with details
  on.
