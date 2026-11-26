# Google Flights Scraper

Get **flight prices and itineraries from Google Flights** for any route and date, as clean JSON,
CSV or Excel: price, airline, flight numbers, stops and layovers, departure and arrival times,
duration, aircraft, legroom and CO₂, plus Google's own verdict on whether today's price is
**low, typical or high**. One-way or round trip, any cabin, up to 9 passengers, many routes per
run. No coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Travel deal sites and newsletters:** check fares on your routes every day and post the drops.
- **Travel agents and corporate travel teams:** compare airlines and times for a list of trips.
- **Price trackers and analysts:** record fares over time for any route.
- **AI travel assistants:** give an agent live Google Flights prices through MCP.

**A real result** (JFK → LAX, 15 Jan 2027, economy, 1 adult):

```json
{
  "origin": "JFK",
  "destination": "LAX",
  "departureDate": "2027-01-15",
  "tripType": "one_way",
  "cabinClass": "economy",
  "currency": "USD",
  "price": 179,
  "priceLevel": "typical",
  "typicalPriceLow": 70,
  "typicalPriceHigh": 215,
  "isBest": true,
  "airline": "JetBlue",
  "flightNumbers": ["B6423"],
  "stops": 0,
  "layovers": [],
  "departAt": "2027-01-15T17:30",
  "arriveAt": "2027-01-15T20:59",
  "duration": "6 hr 29 min",
  "co2Kg": 437,
  "co2TypicalKg": 326,
  "co2DiffPercent": 34,
  "legs": [
    {
      "flightNumber": "B6423",
      "airline": "JetBlue",
      "from": "JFK",
      "fromName": "John F. Kennedy International Airport",
      "to": "LAX",
      "toName": "Los Angeles International Airport",
      "departAt": "2027-01-15T17:30",
      "arriveAt": "2027-01-15T20:59",
      "durationMinutes": 389,
      "aircraft": "Airbus A320",
      "legroom": "33 in"
    }
  ]
}
```

## How to use it

1. Enter **From** and **To** as 3-letter airport or city codes (`JFK`, `LHR`, or `NYC` / `LON`
   for every airport in a city) and a **departure date**. Add a **return date** for a round trip.
2. Set passengers, cabin and any filters (stops, airlines, price, times).
3. Click **Start**. Each flight option is one row.

To check many trips at once, list them under **More routes**:

```json
[
  { "origin": "JFK", "destination": "LAX", "departureDate": "2027-01-15" },
  { "origin": "SFO", "destination": "NRT", "departureDate": "2027-03-01", "returnDate": "2027-03-10" }
]
```

## Run it on a schedule

Save your routes as a task and schedule it daily in **Schedules** to build a fare history.
Each row has `scrapedAt`, and `priceLevel` with the typical range tells you at a glance whether
today's fare is a deal. Send results to Google Sheets, Slack or email from the task's
**Integrations** tab.

## Why this one

- **Google's price verdict on every row:** low, typical or high, with the typical price range,
  plus optional 60-day price history.
- **Every leg in detail:** flight numbers, airlines, airports, local times, aircraft, legroom,
  layover airports and waiting times, and CO₂ against the route's typical emissions.
- **Fast and simple:** one request per search. A route usually takes 5–10 seconds, and several
  routes run in parallel.
- **Real filters:** stops, airlines to keep or drop, maximum price, maximum duration and a
  departure-time window.
- **Pay only for flights.** Proxy and compute costs are included.

## Pricing

**$0.50 per 1,000 flights** on Apify's Free plan, with store discounts on paid plans, plus
Apify's standard run-start fee. A typical search returns 15–30 flights, so one route costs about
a cent and a half. **Maximum results** is a hard cap, and Apify's maximum cost per run also
works: if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered
so far.

## Input

| Field | What it does |
|---|---|
| `origin` / `destination` | 3-letter airport or city codes. |
| `departureDate` / `returnDate` | `YYYY-MM-DD`. Leave the return date empty for one-way. |
| `routes` | Several searches: a list of `{origin, destination, departureDate, returnDate}`. |
| `adults`, `children`, `infantsInSeat`, `infantsOnLap` | Up to 9 passengers. Prices are totals. |
| `cabinClass` | `economy`, `premium_economy`, `business` or `first`. |
| `maxStops` | `any`, `0` (nonstop), `1` or `2`. |
| `airlines` / `excludeAirlines` | 2-letter airline codes to keep or drop. |
| `maxPrice`, `maxDurationMinutes` | Drop expensive or long itineraries. |
| `departureTimeFrom` / `departureTimeTo` | Local departure window, e.g. `06:00`–`12:00`. |
| `sortBy` | `best` (Google's order), `price`, `duration` or `departure`. |
| `maxResultsPerSearch`, `maxResults` | Caps per search and for the run. |
| `currency`, `market`, `language` | e.g. `EUR`, `DE`, `de`. Fares can differ by market. |
| `includePriceInsights`, `includePriceHistory` | Google's price verdict (on by default) and 60-day history. |

## Output

| Field | Description |
|---|---|
| `origin`, `destination`, `departureDate`, `returnDate`, `tripType`, `cabinClass`, `passengers` | The search |
| `price`, `currency` | Total price for all passengers (round trips: the round-trip total) |
| `priceLevel`, `typicalPriceLow`, `typicalPriceHigh` | Google's verdict for the search and its typical range |
| `isBest`, `rank` | Whether Google lists it among the best flights, and its position |
| `airline`, `airlineCodes`, `flightNumbers` | Who flies it |
| `stops`, `layovers` | Number of stops; each layover's airport, city and minutes |
| `departAt`, `arriveAt`, `totalDurationMinutes`, `duration` | Local times and total time |
| `co2Kg`, `co2TypicalKg`, `co2DiffPercent` | Emissions, and how they compare with the route's typical flight |
| `legs` | Each flight segment: number, airline, airports, times, minutes, aircraft, legroom |
| `googleFlightsUrl` | The same search on Google Flights |

## Use it from Claude, Cursor or any AI agent (MCP)

Add this to your client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "google-flights": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/google-flights-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http google-flights "https://mcp.apify.com?tools=viridian_layout_ea2/google-flights-scraper"
```

Then ask, for example: *"Find the cheapest nonstop from New York to London on 1 February and
tell me whether that price is a good deal."*

## Notes

- Not affiliated with or endorsed by Google. It reads the same public results as google.com/travel/flights.
- It returns the flights Google lists on its results page for each search (usually 15–30,
  the best options plus the other flights Google shows by default).
- Round-trip rows are outbound options; `price` is the round-trip total Google shows for them.
- Prices change constantly. Every row has `scrapedAt`, and booking happens on Google Flights or
  the airline's site.
