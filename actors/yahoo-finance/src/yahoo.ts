/**
 * Yahoo Finance: endpoint URLs and parsers for its public JSON APIs
 * (quote, quoteSummary, chart, fundamentals timeseries, options, search,
 * predefined screeners). Pure functions, tested on saved answers.
 */

const Q1 = "https://query1.finance.yahoo.com";
const Q2 = "https://query2.finance.yahoo.com";
const enc = encodeURIComponent;

export const urls = {
  quote: (symbols: string[]) => `${Q1}/v7/finance/quote?symbols=${symbols.map(enc).join(",")}&crumb={crumb}`,
  summary: (symbol: string, modules: string[]) => `${Q2}/v10/finance/quoteSummary/${enc(symbol)}?modules=${modules.join(",")}&crumb={crumb}`,
  chart: (symbol: string, o: { range?: string; interval: string; start?: number; end?: number }) =>
    `${Q1}/v8/finance/chart/${enc(symbol)}?interval=${o.interval}&events=div%2Csplits&includeAdjustedClose=true&${o.start ? `period1=${o.start}&period2=${o.end ?? Math.floor(Date.now() / 1000)}` : `range=${o.range ?? "1y"}`}`,
  timeseries: (symbol: string, types: string[], start: number) => `${Q2}/ws/fundamentals-timeseries/v1/finance/timeseries/${enc(symbol)}?type=${types.join(",")}&period1=${start}&period2=${Math.floor(Date.now() / 1000)}&crumb={crumb}`,
  options: (symbol: string, date?: number) => `${Q2}/v7/finance/options/${enc(symbol)}?${date ? `date=${date}&` : ""}crumb={crumb}`,
  search: (q: string, news: number, quotes: number) => `${Q2}/v1/finance/search?q=${enc(q)}&newsCount=${news}&quotesCount=${quotes}&enableFuzzyQuery=false`,
  screener: (id: string, count: number, offset = 0) => `${Q2}/v1/finance/screener/predefined/saved?scrIds=${enc(id)}&count=${count}&start=${offset}&crumb={crumb}`,
};

export const SCREENERS = ["day_gainers", "day_losers", "most_actives", "most_shorted_stocks", "undervalued_growth_stocks", "growth_technology_stocks", "undervalued_large_caps", "aggressive_small_caps", "small_cap_gainers", "conservative_foreign_funds", "high_yield_bond", "top_mutual_funds", "portfolio_anchors", "solid_large_growth_funds", "all_cryptocurrencies_us"];

const iso = (sec: unknown) => (typeof sec === "number" && sec > 0 ? new Date(sec * 1000).toISOString() : null);
const day = (sec: unknown) => iso(sec)?.slice(0, 10) ?? null;
/** Yahoo's {raw, fmt} wrappers -> raw. */
const raw = (v: any) => (v && typeof v === "object" && "raw" in v ? v.raw : v && typeof v === "object" && !Object.keys(v).length ? null : v ?? null);

/** The main quote fields, in a stable order and with readable dates. */
export function toQuote(q: any) {
  return {
    symbol: q.symbol ?? null,
    name: q.longName ?? q.shortName ?? q.displayName ?? null,
    type: q.quoteType ?? null,
    exchange: q.fullExchangeName ?? q.exchange ?? null,
    currency: q.currency ?? null,
    price: q.regularMarketPrice ?? null,
    change: q.regularMarketChange ?? null,
    changePercent: q.regularMarketChangePercent ?? null,
    previousClose: q.regularMarketPreviousClose ?? null,
    open: q.regularMarketOpen ?? null,
    dayHigh: q.regularMarketDayHigh ?? null,
    dayLow: q.regularMarketDayLow ?? null,
    volume: q.regularMarketVolume ?? null,
    avgVolume3Month: q.averageDailyVolume3Month ?? null,
    marketCap: q.marketCap ?? null,
    sharesOutstanding: q.sharesOutstanding ?? null,
    fiftyTwoWeekHigh: q.fiftyTwoWeekHigh ?? null,
    fiftyTwoWeekLow: q.fiftyTwoWeekLow ?? null,
    fiftyDayAverage: q.fiftyDayAverage ?? null,
    twoHundredDayAverage: q.twoHundredDayAverage ?? null,
    trailingPE: q.trailingPE ?? null,
    forwardPE: q.forwardPE ?? null,
    epsTrailing: q.epsTrailingTwelveMonths ?? null,
    epsForward: q.epsForward ?? null,
    priceToBook: q.priceToBook ?? null,
    dividendRate: q.dividendRate ?? q.trailingAnnualDividendRate ?? null,
    dividendYield: q.dividendYield ?? (q.trailingAnnualDividendYield != null ? q.trailingAnnualDividendYield * 100 : null),
    earningsDate: iso(q.earningsTimestamp ?? q.earningsTimestampStart),
    analystRating: q.averageAnalystRating ?? null,
    preMarketPrice: q.preMarketPrice ?? null,
    postMarketPrice: q.postMarketPrice ?? null,
    marketState: q.marketState ?? null,
    marketTime: iso(q.regularMarketTime),
  };
}

export function parseQuotes(j: any): ReturnType<typeof toQuote>[] {
  return (j?.quoteResponse?.result ?? []).map(toQuote);
}

export const SUMMARY_MODULES = ["assetProfile", "summaryDetail", "defaultKeyStatistics", "financialData", "calendarEvents", "recommendationTrend"];

/** Company profile, key statistics, analyst targets and next earnings from quoteSummary. */
export function parseSummary(j: any) {
  const r = j?.quoteSummary?.result?.[0];
  if (!r) return null;
  const p = r.assetProfile ?? {}, s = r.summaryDetail ?? {}, k = r.defaultKeyStatistics ?? {}, f = r.financialData ?? {}, c = r.calendarEvents ?? {};
  const trend = r.recommendationTrend?.trend?.[0];
  return {
    sector: p.sector ?? null,
    industry: p.industry ?? null,
    employees: p.fullTimeEmployees ?? null,
    website: p.website ?? null,
    country: p.country ?? null,
    city: p.city ?? null,
    description: p.longBusinessSummary ?? null,
    officers: (p.companyOfficers ?? []).slice(0, 10).map((o: any) => ({ name: o.name, title: o.title, age: o.age ?? null, pay: raw(o.totalPay) })),
    beta: raw(s.beta) ?? raw(k.beta),
    enterpriseValue: raw(k.enterpriseValue),
    pegRatio: raw(k.pegRatio),
    priceToSales: raw(s.priceToSalesTrailing12Months),
    enterpriseToEbitda: raw(k.enterpriseToEbitda),
    profitMargin: raw(f.profitMargins) ?? raw(k.profitMargins),
    operatingMargin: raw(f.operatingMargins),
    grossMargin: raw(f.grossMargins),
    returnOnEquity: raw(f.returnOnEquity),
    returnOnAssets: raw(f.returnOnAssets),
    revenue: raw(f.totalRevenue),
    revenueGrowth: raw(f.revenueGrowth),
    earningsGrowth: raw(f.earningsGrowth),
    ebitda: raw(f.ebitda),
    totalCash: raw(f.totalCash),
    totalDebt: raw(f.totalDebt),
    debtToEquity: raw(f.debtToEquity),
    freeCashflow: raw(f.freeCashflow),
    payoutRatio: raw(s.payoutRatio),
    exDividendDate: day(raw(s.exDividendDate)),
    shortPercentOfFloat: raw(k.shortPercentOfFloat),
    heldPercentInsiders: raw(k.heldPercentInsiders),
    heldPercentInstitutions: raw(k.heldPercentInstitutions),
    targetMeanPrice: raw(f.targetMeanPrice),
    targetHighPrice: raw(f.targetHighPrice),
    targetLowPrice: raw(f.targetLowPrice),
    recommendation: f.recommendationKey ?? null,
    analystCount: raw(f.numberOfAnalystOpinions),
    analystTrend: trend ? { strongBuy: trend.strongBuy, buy: trend.buy, hold: trend.hold, sell: trend.sell, strongSell: trend.strongSell } : null,
    nextEarningsDate: day(raw(c.earnings?.earningsDate?.[0])),
  };
}

/** Price history bars (and dividends / splits) from the chart endpoint. */
export function parseChart(j: any) {
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  const ts: number[] = r.timestamp ?? [];
  const q = r.indicators?.quote?.[0] ?? {};
  const adj = r.indicators?.adjclose?.[0]?.adjclose ?? [];
  const intraday = /m|h/.test(r.meta?.dataGranularity ?? "") && !/mo/.test(r.meta?.dataGranularity ?? "");
  const bars = ts
    .map((t, i) => ({
      date: intraday ? iso(t) : day(t),
      open: q.open?.[i] ?? null,
      high: q.high?.[i] ?? null,
      low: q.low?.[i] ?? null,
      close: q.close?.[i] ?? null,
      adjClose: adj[i] ?? null,
      volume: q.volume?.[i] ?? null,
    }))
    .filter((b) => b.close != null);
  const dividends = Object.values(r.events?.dividends ?? {}).map((d: any) => ({ date: day(d.date), amount: d.amount }));
  const splits = Object.values(r.events?.splits ?? {}).map((s: any) => ({ date: day(s.date), ratio: s.splitRatio ?? `${s.numerator}:${s.denominator}` }));
  return { currency: r.meta?.currency ?? null, interval: r.meta?.dataGranularity ?? null, bars, dividends, splits };
}

/** Line items kept from Yahoo's fundamentals timeseries (income, balance sheet, cash flow). */
export const STATEMENT_ITEMS = [
  "TotalRevenue", "CostOfRevenue", "GrossProfit", "ResearchAndDevelopment", "SellingGeneralAndAdministration", "OperatingIncome", "EBITDA", "NetIncome", "BasicEPS", "DilutedEPS", "DilutedAverageShares",
  "TotalAssets", "TotalLiabilitiesNetMinorityInterest", "StockholdersEquity", "CashAndCashEquivalents", "TotalDebt", "NetDebt", "WorkingCapital",
  "OperatingCashFlow", "CapitalExpenditure", "FreeCashFlow", "RepurchaseOfCapitalStock", "CashDividendsPaid",
];
export const statementTypes = (periods: ("annual" | "quarterly")[]) => periods.flatMap((p) => STATEMENT_ITEMS.map((i) => `${p}${i}`));

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One row per period (annual or quarterly) with every line item for that date. */
export function parseTimeseries(j: any) {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const r of j?.timeseries?.result ?? []) {
    const type: string | undefined = r?.meta?.type?.[0];
    if (!type || !Array.isArray(r[type])) continue;
    const period = type.startsWith("annual") ? "annual" : type.startsWith("quarterly") ? "quarterly" : "trailing";
    const item = lcFirst(type.replace(/^(annual|quarterly|trailing)/, ""));
    for (const v of r[type]) {
      if (!v?.asOfDate) continue;
      const key = `${period}|${v.asOfDate}`;
      const row = byKey.get(key) ?? { period, periodEnd: v.asOfDate, currency: v.currencyCode ?? null };
      row[item] = v.reportedValue?.raw ?? null;
      byKey.set(key, row);
    }
  }
  return [...byKey.values()].sort((a, b) => String(b.periodEnd).localeCompare(String(a.periodEnd)) || String(a.period).localeCompare(String(b.period)));
}

/** Options chain for one expiration: one row per contract. */
export function parseOptions(j: any) {
  const r = j?.optionChain?.result?.[0];
  if (!r) return null;
  const rows: Record<string, unknown>[] = [];
  for (const o of r.options ?? []) {
    for (const [kind, list] of [["call", o.calls ?? []], ["put", o.puts ?? []]] as const) {
      for (const c of list) {
        rows.push({
          contractSymbol: c.contractSymbol,
          optionType: kind,
          expiration: day(c.expiration),
          strike: c.strike ?? null,
          lastPrice: c.lastPrice ?? null,
          bid: c.bid ?? null,
          ask: c.ask ?? null,
          change: c.change ?? null,
          percentChange: c.percentChange ?? null,
          volume: c.volume ?? null,
          openInterest: c.openInterest ?? null,
          impliedVolatility: c.impliedVolatility ?? null,
          inTheMoney: !!c.inTheMoney,
          lastTradeDate: iso(c.lastTradeDate),
          currency: c.currency ?? null,
        });
      }
    }
  }
  return { expirations: (r.expirationDates ?? []) as number[], underlyingPrice: r.quote?.regularMarketPrice ?? null, contracts: rows };
}

/** Search: matching symbols and news articles. */
export function parseSearch(j: any) {
  return {
    quotes: (j?.quotes ?? []).filter((q: any) => q.symbol).map((q: any) => ({ symbol: q.symbol, name: q.longname ?? q.shortname ?? null, type: q.quoteType ?? null, exchange: q.exchDisp ?? q.exchange ?? null })),
    news: (j?.news ?? []).map((n: any) => ({
      title: n.title ?? null,
      publisher: n.publisher ?? null,
      url: n.link ?? null,
      publishedAt: iso(n.providerPublishTime),
      type: n.type ?? null,
      relatedTickers: n.relatedTickers ?? [],
      thumbnail: n.thumbnail?.resolutions?.[0]?.url ?? null,
      uuid: n.uuid ?? null,
    })),
  };
}

export function parseScreener(j: any) {
  const r = j?.finance?.result?.[0];
  if (!r) return null;
  return { title: r.title ?? null, total: r.total ?? null, quotes: (r.quotes ?? []).map(toQuote) };
}
