# Google Maps Scraper

Get **Google Maps places as data**, in clean JSON, CSV or Excel: business name, categories,
full address, **phone**, **website**, **rating and review count**, opening hours, coordinates,
neighborhood, accessibility and other attributes, closed status and Maps link. Search any
business type in any city, ZIP code or neighborhood, **past Google Maps' 120-result limit**, and
filter for leads (for example, businesses without a website). No browser, no API key, no coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Sales and lead generation:** build lists of local businesses with phones and websites.
- **Agencies:** find businesses with no website, few reviews or low ratings to pitch.
- **Market research:** count and map competitors, categories and ratings by area.
- **Data and AI projects:** fresh local-business data for any city in the world.

**A real result** (`dentists` in `Austin, TX`; long lists shortened):

```json
{
  "placeId": "ChIJwd0CVUC0RIYRECf0q-aVEkA",
  "name": "River Park Cosmetic & Implant Dentistry",
  "category": "Dentist",
  "categories": ["Dentist", "Cosmetic dentist", "Dental clinic", "Orthodontist"],
  "address": "4410 E Riverside Dr #150, Austin, TX 78741",
  "street": "4410 E Riverside Dr #150",
  "city": "Austin",
  "neighborhood": "Pleasant Valley",
  "countryCode": "US",
  "lat": 30.2336753,
  "lng": -97.721006,
  "rating": 4.6,
  "reviewsCount": 577,
  "phone": "(512) 669-5049",
  "phoneInternational": "+1 512-669-5049",
  "website": "https://riverparkdentalatx.com/",
  "openingHours": [{ "day": "Friday", "hours": "9 AM–3 PM" }, { "day": "Saturday", "hours": "Closed" }],
  "attributes": { "Accessibility": ["Wheelchair accessible entrance", "Wheelchair accessible parking lot"] },
  "permanentlyClosed": false,
  "timezone": "America/Chicago",
  "googleMapsUrl": "https://www.google.com/maps/place/?q=place_id:ChIJwd0CVUC0RIYRECf0q-aVEkA"
}
```

## How to use it

1. Under **Search terms**, add what you're looking for: `dentists`, `coffee shops`, `roofers`.
2. Under **Locations**, add where: `Austin, TX`, `Manchester, UK`, `10001`. Each term runs in
   each location. (Or paste Google Maps search links instead.)
3. Set **Maximum places per search**, and any filters.
4. Click **Start**. Each place is one row.

## Why this one

- **About 8 times cheaper** than the most popular Google Maps scraper, with phone, website,
  hours and attributes included in the one price.
- **More than 120 places per search.** Google Maps stops at about 120 per map view; this Actor
  covers the area with a grid of smaller views, nearest first: 400 dentists in Austin in one
  test run.
- **Lead filters that save money:** minimum rating and reviews, categories, only with a phone,
  and **only businesses without a website** (web-design leads). Places left out are free.
- **Clean location handling:** type a city, ZIP or neighborhood; results far outside the area
  are dropped.
- **Fast and light:** the same data call Google Maps uses, no browser. 200 places in under 30
  seconds in our tests.
- **Any country and language:** names, categories and hours in the language you choose.

## Pricing

**$0.50 per 1,000 places** on Apify's Free plan, with store discounts on paid plans, plus Apify's
standard run-start fee. Proxy and compute costs are included. **Maximum places** is a hard cap,
and Apify's maximum cost per run also works: if your limit is reached mid-run, the Actor stops
cleanly and keeps everything delivered so far.

## Input

| Field | What it does |
|---|---|
| `searchTerms` | What to search for. |
| `locations` | Where: cities, ZIP or postal codes, neighborhoods, addresses. |
| `startUrls` | Google Maps search links (their map view is used). |
| `maxPlacesPerSearch` | Cap per term and location (default 100). |
| `searchRadiusKm` | Grid radius around the location (0 = automatic). |
| `language`, `country` | e.g. `en` / `us`, `de` / `de`. |
| `minRating`, `minReviews` | Quality filters. |
| `categoryFilter` | Only categories containing these words. |
| `websiteFilter` | `any`, `with` or `without` a website. |
| `onlyWithPhone`, `skipClosed` | Leave out places without a phone, or closed ones (default on). |
| `maxResults` | Hard cap on places for the run: your cost control. |

## Output

| Field | Description |
|---|---|
| `name`, `category`, `categories` | The business |
| `address`, `street`, `city`, `neighborhood`, `countryCode` | Where it is |
| `lat`, `lng`, `timezone` | Coordinates and time zone |
| `phone`, `phoneInternational`, `website` | How to reach it |
| `rating`, `reviewsCount`, `priceLevel` | Google rating, number of reviews, price level (`$$`) |
| `openingHours` | Each day's hours |
| `attributes` | Accessibility, amenities, offerings, payments and more |
| `description` | The business's own short description, when it has one |
| `permanentlyClosed`, `temporarilyClosed` | Closed status |
| `placeId`, `cid`, `featureId`, `googleMapsUrl` | Google's ids and a Maps link |
| `searchTerm`, `searchLabel`, `rank` | Which search found it, and its position |

## Examples

**Plumbers in three cities, at least 4 stars**
```json
{ "searchTerms": ["plumbers"], "locations": ["Denver, CO", "Phoenix, AZ", "Tampa, FL"], "minRating": 4, "maxPlacesPerSearch": 200 }
```

**Restaurants without a website (web-design leads)**
```json
{ "searchTerms": ["restaurant"], "locations": ["Leeds, UK"], "country": "gb", "websiteFilter": "without", "onlyWithPhone": true, "maxPlacesPerSearch": 500 }
```

**Every coffee shop in a ZIP code**
```json
{ "searchTerms": ["coffee"], "locations": ["78704"], "maxPlacesPerSearch": 300, "searchRadiusKm": 6 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-maps": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-maps-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http google-maps "https://mcp.apify.com?tools=viridian_layout_ea2/google-maps-scraper"
```

Then ask, for example: *"Find 50 roofing companies in Dallas with fewer than 20 reviews and
list their phone numbers."*

## Notes

- Not affiliated with or endorsed by Google. It reads the same public listings as
  google.com/maps.
- It returns the business details shown in Maps search results; it doesn't read individual
  reviews.
- Business contact details are public business information. Use them in line with the
  marketing and privacy laws that apply to you.
