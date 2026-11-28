import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseChart, parseOptions, parseQuotes, parseScreener, parseSearch, parseSummary, parseTimeseries, statementTypes, urls } from "../src/yahoo.ts";

const fx = (f: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${f}.json.gz`, import.meta.url))).toString("utf8"));

test("quotes for stocks, crypto, index, currency and ETF", () => {
  const q = parseQuotes(fx("quote"));
  assert.deepEqual(q.map((x) => [x.symbol, x.type]), [["AAPL", "EQUITY"], ["BTC-USD", "CRYPTOCURRENCY"], ["^GSPC", "INDEX"], ["EURUSD=X", "CURRENCY"], ["SPY", "ETF"]]);
  assert.deepEqual([q[0].name, q[0].price, q[0].currency, q[0].marketCap], ["Apple Inc.", 358.54, "USD", 5210368901120]);
  assert.equal(q[0].earningsDate, "2026-11-02T21:00:00.000Z");
  assert.deepEqual(parseQuotes({}), []);
});

test("profile and statistics", () => {
  const s = parseSummary(fx("summary"))!;
  assert.deepEqual([s.sector, s.industry, s.employees, s.website], ["Technology", "Consumer Electronics", 167000, "https://www.apple.com"]);
  assert.deepEqual([s.recommendation, s.analystCount, s.targetMeanPrice, s.nextEarningsDate], ["buy", 39, 345.6313, "2027-01-28"]);
  assert.deepEqual(s.analystTrend, { strongBuy: 6, buy: 20, hold: 13, sell: 3, strongSell: 3 });
  assert.equal(s.officers.length, 10);
  assert.equal(parseSummary({}), null);
});

test("history, financials, options, news, screener", () => {
  const c = parseChart(fx("chart"))!;
  assert.deepEqual([c.currency, c.interval, c.bars.length], ["USD", "1d", 251]);
  assert.equal(c.bars[0].date, "2025-11-28");
  assert.equal(c.dividends.length, 4);
  const f = parseTimeseries(fx("timeseries"));
  assert.deepEqual(f[0], { period: "annual", periodEnd: "2026-09-30", currency: "USD", totalAssets: 404548000000, totalRevenue: 478834000000, freeCashFlow: 136056000000, netIncome: 132175000000, dilutedEPS: 8.98 });
  const o = parseOptions(fx("options"))!;
  assert.deepEqual([o.expirations.length, o.underlyingPrice, o.contracts.length], [23, 358.54, 93]);
  assert.deepEqual([o.contracts[0].optionType, o.contracts[0].strike, o.contracts[0].expiration], ["call", 270, "2026-11-30"]);
  assert.ok(o.contracts.some((x) => x.optionType === "put"));
  const s = parseSearch(fx("search"));
  assert.equal(s.quotes[0].symbol, "AAPL");
  assert.equal(s.news.length, 20);
  assert.match(s.news[0].url!, /^https:\/\/finance\.yahoo\.com\//);
  const sc = parseScreener(fx("screener"))!;
  assert.deepEqual([sc.title, sc.total, sc.quotes.length], ["Most Actives", 193, 100]);
  assert.equal(statementTypes(["annual"]).length, 23);
  assert.match(urls.chart("^GSPC", { interval: "1d", range: "5y" }), /chart\/%5EGSPC\?interval=1d.*range=5y/);
  assert.match(urls.quote(["AAPL", "EURUSD=X"]), /symbols=AAPL,EURUSD%3DX&crumb=\{crumb\}/);
});
