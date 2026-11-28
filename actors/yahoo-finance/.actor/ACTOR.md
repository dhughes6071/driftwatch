# Yahoo Finance Scraper

Get **Yahoo Finance data** as clean JSON, CSV or Excel for **stocks, ETFs, indexes, crypto,
currencies, futures and funds** in one Actor: **live quotes** (price, change, volume, market cap,
P/E, EPS, dividend yield, 52-week range, next earnings), **company profile and key statistics**
(sector, employees, margins, growth, debt, analyst targets and ratings), **price history** at any
interval from 1 minute to 3 months, **financial statements** (annual and quarterly), **options
chains** and **news**. Start from **symbols**, **company names**, or Yahoo's **screeners** (day
gainers, most actives, undervalued large caps…). No login, no API key.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Investors and traders:** watchlists, screeners and price history in a spreadsheet.
- **Analysts and quants:** fundamentals and 10+ years of daily prices for backtests and models.
- **Fintech apps and newsletters:** a daily feed of movers, earnings dates and news.
- **AI agents:** fresh market data for research and reports.

**A real result** (quote with profile, shortened):

```json
{
  "dataType": "quote",
  "symbol": "AAPL",
  "name": "Apple Inc.",
  "type": "EQUITY",
  "exchange": "NasdaqGS",
  "currency": "USD",
  "price": 358.54,
  "marketCap": 5210368901120,
  "trailingPE": 39.926506,
  "dividendYield": 0.3,
  "earningsDate": "2026-11-02T21:00:00.000Z",
  "sector": "Technology",
  "industry": "Consumer Electronics",
  "employees": 167000,
  "profitMargin": 0.27604,
  "revenueGrowth": 0.117,
  "targetMeanPrice": 345.6313,
  "recommendation": "buy",
  "analystCount": 39,
  "analystTrend": { "strongBuy": 6, "buy": 20, "hold": 13, "sell": 3, "strongSell": 3 },
  "nextEarningsDate": "2027-01-28"
}
```

Other row types look like this (real values, shortened):

```json
{ "dataType": "history", "symbol": "AAPL", "date": "2025-11-28", "open": 277.26, "high": 279, "low": 275.99, "close": 278.85, "adjClose": 277.88, "volume": 20135600, "dividend": null }
{ "dataType": "financials", "symbol": "AAPL", "period": "annual", "periodEnd": "2026-09-30", "totalRevenue": 478834000000, "netIncome": 132175000000, "dilutedEPS": 8.98, "freeCashFlow": 136056000000 }
{ "dataType": "option", "symbol": "AAPL", "contractSymbol": "AAPL261130C00270000", "optionType": "call", "expiration": "2026-11-30", "strike": 270, "bid": 87.05, "ask": 90.1, "openInterest": 2, "impliedVolatility": 1.156 }
{ "dataType": "news", "symbol": "AAPL", "title": "…", "publisher": "24/7 Wall St.", "url": "https://finance.yahoo.com/…", "publishedAt": "2026-11-28T15:55:02.000Z" }
```

## How to use it

1. Add **symbols** (AAPL, SPY, ^GSPC, BTC-USD, EURUSD=X, GC=F, SAP.DE, 7203.T…), **company
   names** to look up, and/or pick **screeners**.
2. Pick the **data to get**: quote, profile, history, financials, options, news.
3. For history, choose a **range** (or start/end dates) and an **interval**.
4. Click **Start**. Every row has a `dataType` so you can filter the table.

## Why this one

- **Everything in one run:** quotes, fundamentals, history, statements, options and news for the
  same symbols.
- **Screeners built in:** day gainers, losers, most actives, undervalued growth and more.
- **Cheap for big history pulls:** price bars, options and news are $0.20 per 1,000 rows.
- **Fast:** 53,000 rows (10 years of daily prices, options, news and statements for 20 stocks) in
  one run in our tests.

## Pricing

| Event | Price |
|---|---|
| Quote (one symbol, with profile and statistics if chosen) | **$1.00 per 1,000 symbols** |
| Data row (price bar, financial period, option contract or news article) | **$0.20 per 1,000 rows** |

Plus Apify's standard run-start fee. Paid Apify plans get store discounts. Proxy and compute costs
are included. **Maximum rows in total** is a hard cap, and Apify's maximum cost per run also
works: if your limit is reached mid-run, the Actor stops cleanly and keeps everything delivered
so far.

## Input

| Field | What it does |
|---|---|
| `symbols` | Yahoo tickers. |
| `searchQueries` | Company names; the best match is used. |
| `screeners` | `day_gainers`, `day_losers`, `most_actives`, `most_shorted_stocks`, `undervalued_growth_stocks`, `growth_technology_stocks`, `undervalued_large_caps`, `aggressive_small_caps`, `small_cap_gainers`, funds and crypto lists. |
| `screenerLimit` | Symbols per screener (default 100). |
| `include` | `quote`, `profile`, `history`, `financials`, `options`, `news` (default quote + profile). |
| `historyRange`, `historyInterval` | e.g. `1y` and `1d`; `max` for full history; `1m`–`90m` for intraday. |
| `startDate`, `endDate` | Exact history window instead of a range. |
| `financialsPeriod` | `annual`, `quarterly` or `both`. |
| `optionExpirations` | Expiration dates per symbol, nearest first (default 1). |
| `newsCount` | News articles per symbol (default 10). |
| `maxResults` | Hard cap on rows for the run. |

## Output

| Row type | Main fields |
|---|---|
| `quote` | `symbol`, `name`, `type`, `exchange`, `currency`, `price`, `change`, `changePercent`, `volume`, `marketCap`, `trailingPE`, `forwardPE`, `epsTrailing`, `dividendYield`, `fiftyTwoWeekHigh/Low`, `earningsDate`, `analystRating` |
| `quote` + profile | `sector`, `industry`, `employees`, `website`, `description`, `officers`, `beta`, margins, growth, `totalCash`, `totalDebt`, `freeCashflow`, `targetMeanPrice`, `recommendation`, `analystTrend`, `nextEarningsDate` |
| `history` | `date`, `open`, `high`, `low`, `close`, `adjClose`, `volume`, `dividend`, `split` |
| `financials` | `period`, `periodEnd`, revenue, gross profit, operating income, EBITDA, net income, EPS, assets, liabilities, equity, cash, debt, operating cash flow, capex, free cash flow, buybacks, dividends paid |
| `option` | `contractSymbol`, `optionType`, `expiration`, `strike`, `lastPrice`, `bid`, `ask`, `volume`, `openInterest`, `impliedVolatility`, `inTheMoney` |
| `news` | `title`, `publisher`, `url`, `publishedAt`, `relatedTickers`, `thumbnail` |

## Examples

**Today's top gainers with fundamentals**
```json
{ "screeners": ["day_gainers"], "include": ["quote", "profile"] }
```

**10 years of daily prices for a watchlist**
```json
{ "symbols": ["AAPL", "MSFT", "SPY", "BTC-USD"], "include": ["history"], "historyRange": "10y", "historyInterval": "1d" }
```

**Quarterly financials and the full options chain for one stock**
```json
{ "symbols": ["NVDA"], "include": ["financials", "options"], "financialsPeriod": "quarterly", "optionExpirations": 50 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "yahoo-finance": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/yahoo-finance-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http yahoo-finance "https://mcp.apify.com?tools=viridian_layout_ea2/yahoo-finance-scraper"
```

Then ask, for example: *"Get today's day gainers from Yahoo Finance with their sector, P/E and
analyst targets, and flag any reporting earnings this week."*

## Notes

- Not affiliated with or endorsed by Yahoo. It reads Yahoo Finance's public data, the same data
  its website shows without logging in. Data can be delayed; check `marketTime`.
- Some fields only exist for some asset types (for example no P/E for currencies, no options for
  most crypto).
- Not investment advice.
