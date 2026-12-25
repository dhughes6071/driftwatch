# Airbnb Scraper

Get **Airbnb listings** for any city, neighborhood or Airbnb search link as clean JSON, CSV or
Excel: **price for your dates and guests** (total, per night, original price before a discount,
fee breakdown), **rating and reviews count**, bedrooms, beds, baths, badges (Guest favorite,
Superhost), coordinates and photos. Turn on **listing details** for the full description,
amenities, house rules, safety notes, sub-ratings, review highlights and host (superhost, rating,
years hosting, response rate). Goes **past Airbnb's 270-results-per-search cap** by splitting big
searches into price ranges. No login, no API keys.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Short-term rental investors and hosts:** compare prices, occupancy signals and ratings across
  a market before buying or pricing a property.
- **Property managers:** track competitors' nightly rates for the dates that matter.
- **Travel and data teams:** build datasets of listings with coordinates for maps and analysis.
- **Researchers:** study housing and tourism with real listing data.

**A real result** (from a search for Austin, TX, 10 to 12 Dec 2026, 2 adults, with listing details;
lists shortened):

```json
{
  "id": "1454618207724429850",
  "url": "https://www.airbnb.com/rooms/1454618207724429850",
  "name": "Cozy Clarksville Studio",
  "title": "Apartment in Austin",
  "latitude": 30.27507,
  "longitude": -97.75486,
  "rating": 4.87,
  "reviewsCount": 134,
  "price": 162,
  "originalPrice": 215,
  "priceQualifier": "for 2 nights",
  "pricePerNight": 81,
  "bedrooms": 0,
  "beds": 1,
  "bathrooms": 1,
  "badges": ["Guest favorite"],
  "isSuperhost": true,
  "propertyType": "Entire rental unit",
  "personCapacity": 2,
  "categoryRatings": { "cleanliness": 5, "accuracy": 4.9, "checkin": 4.9, "communication": 4.9, "location": 4.9, "value": 4.8 },
  "host": { "name": "Sangeeta And Chris", "isSuperhost": true, "rating": 4.85, "reviewsCount": 1318, "yearsHosting": 10, "responseRate": "96%" },
  "amenities": ["Hair dryer", "Shampoo", "Conditioner", "Body soap", "…"],
  "houseRules": ["Up to 2 overnight guests", "No pets", "…"],
  "highlights": ["In Castle Hill, close to downtown: A short walk to West Austin Neighborhood Park, with restaurants and coffee shops nearby."]
}
```

## How to use it

1. Add **locations** as you would type them on Airbnb (`Austin, TX`, `Lisbon, Portugal`), or paste
   **Airbnb search links** with your own filters, or **listing links** (`airbnb.com/rooms/123`).
2. Set **Check-in** and **Check-out** and the **guests** for real prices. Optionally filter by type
   of place, price per night, bedrooms, beds and bathrooms, and pick a **currency**.
3. Set **Maximum listings per search**. Above 270 the Actor splits the search into price ranges
   so you get more than Airbnb shows in one search.
4. Turn on **Include listing details** if you need amenities, rules, sub-ratings and the host.
5. Click **Start**.

## Why this one

- **Real prices for your dates:** total, per night, the original price when there's a discount,
  and Airbnb's own price breakdown (nights, cleaning and resort fees, special offers).
- **More than 270 listings per search:** 1,000 New York listings in one search in our tests.
- **Rich details when you want them,** cheap rows when you don't: pay for details only when you
  turn them on.
- **Any currency** Airbnb supports.
- **Fast and cheap:** 800 listings in about 30 seconds in our tests.

## Pricing

| Event | Price |
|---|---|
| Listing (from a search) | **$1.00 per 1,000 listings** |
| Listing with details (details on, or a listing link) | **$2.00 per 1,000 listings** |

Each row is charged once, as one or the other. If a search listing's own page fails, it is charged as
a plain listing, with a `detailsError` note. Plus Apify's standard run-start fee. Paid Apify
plans get store discounts. Proxy and compute costs are included. **Maximum listings in total** is a
hard cap, and Apify's maximum cost per run also works: if your limit is reached mid-run, the Actor
stops cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `locations` | Places to search, as typed on Airbnb. |
| `startUrls` | Airbnb search links, or listing links for full details. |
| `checkIn`, `checkOut` | Dates for real prices (YYYY-MM-DD). |
| `adults`, `children`, `infants`, `pets` | Guests. |
| `roomType` | `any`, `entire`, `private`, `shared` or `hotel`. |
| `priceMin`, `priceMax` | Price per night, in the chosen currency. |
| `minBedrooms`, `minBeds`, `minBathrooms` | Size filters. |
| `currency` | USD, EUR, GBP and so on (default USD). |
| `maxListingsPerSearch` | Cap per search (default 100; above 270 uses price splitting). |
| `includeDetails` | Also read each listing's page. |
| `maxResults` | Hard cap on rows for the run: your cost control. |

## Output

Every row:

| Field | Description |
|---|---|
| `id`, `url`, `name`, `title`, `subtitle`, `city` | The listing |
| `latitude`, `longitude` | Approximate location (Airbnb rounds it) |
| `rating`, `reviewsCount`, `isNew` | Reviews |
| `price`, `originalPrice`, `priceLabel`, `priceQualifier`, `nights`, `pricePerNight`, `priceBreakdown` | Price for your search |
| `bedrooms`, `beds`, `bathrooms`, `bedInfo` | Size |
| `badges`, `isGuestFavorite`, `isSuperhost` | Badges |
| `photos` | Photo links |
| `searchQuery`, `checkIn`, `checkOut`, `currency`, `scrapedAt` | Context |

With details on, also: `propertyType`, `roomType`, `personCapacity`, `overview`, `description`,
`highlights`, `amenities`, `amenitiesByGroup`, `unavailableAmenities`, `houseRules`,
`safetyAndProperty`, `location`, `categoryRatings`, `ratingDistribution`, `reviewHighlights`,
`host` (`name`, `id`, `isSuperhost`, `isVerified`, `rating`, `reviewsCount`, `yearsHosting`,
`responseRate`, `responseTime`, `about`, `profilePictureUrl`) and `photoTour` (every photo with its
room).

## Examples

**Prices in a city for a weekend**
```json
{ "locations": ["Nashville, TN"], "checkIn": "2027-03-12", "checkOut": "2027-03-14", "adults": 4, "maxListingsPerSearch": 500 }
```

**Large entire homes with full details**
```json
{ "locations": ["Lake Tahoe"], "roomType": "entire", "minBedrooms": 4, "includeDetails": true, "maxListingsPerSearch": 200 }
```

**Details for specific listings**
```json
{ "startUrls": ["https://www.airbnb.com/rooms/1454618207724429850"], "checkIn": "2026-12-10", "checkOut": "2026-12-12" }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "airbnb": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/airbnb-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http airbnb "https://mcp.apify.com?tools=viridian_layout_ea2/airbnb-scraper"
```

Then ask, for example: *"Find 3-bedroom Airbnbs in Asheville for the second weekend of March
under $300 a night with a rating above 4.8, and list the best value ones."*

## Notes

- Not affiliated with or endorsed by Airbnb. It reads the public search and listing pages anyone
  can see without logging in.
- Without dates, Airbnb shows example prices for its own default stay length; set dates for real
  prices.
- Listing links give details but no search price; Airbnb removes or unlists listings, and those are
  reported in the run summary.
- Locations are approximate, as Airbnb shows them before booking.
