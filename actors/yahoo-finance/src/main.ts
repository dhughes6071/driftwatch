/**
 * Apify Actor entry point -- "Yahoo Finance Scraper".
 *
 * Stocks, ETFs, indexes, crypto, currencies and funds from Yahoo Finance:
 * live quotes, company profile and key statistics, price history (any
 * interval), financial statements (annual / quarterly), options chains and
 * news, for symbols you list, company names you search, or Yahoo's
 * predefined screeners (day gainers, most actives...). Everything comes from
 * Yahoo's public JSON endpoints, so it's fast and cheap.
 *
 * MONETIZATION: pay-per-event.
 *   quote     -- one symbol's quote row (with profile and statistics when asked)
 *   data-row  -- one price bar, financial period, option contract or news article
 */
import { Actor, log } from "apify";
import { Blocked, YahooClient } from "./client.ts";
import { SCREENERS, SUMMARY_MODULES, parseChart, parseOptions, parseQuotes, parseScreener, parseSearch, parseSummary, parseTimeseries, statementTypes, urls } from "./yahoo.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["dataType", "symbol", "date", "interval", "contractSymbol", "period", "periodEnd", "uuid"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/yahoo-finance-scraper";
const EV_QUOTE = "quote";
const EV_ROW = "data-row";
const INTERVALS = ["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo"];
const RANGES = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"];

interface Input {
  symbols?: string[];
  searchQueries?: string[];
  screeners?: string[];
  screenerLimit?: number;
  include?: string[];
  historyRange?: string;
  historyInterval?: string;
  startDate?: string;
  endDate?: string;
  financialsPeriod?: "annual" | "quarterly" | "both";
  optionExpirations?: number;
  newsCount?: number;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const include = new Set((input.include?.length ? input.include : ["quote", "profile"]).map((s) => s.toLowerCase()));
  const wantQuote = include.has("quote") || include.has("profile");
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 100_000));
  const interval = INTERVALS.includes(input.historyInterval ?? "") ? input.historyInterval! : "1d";
  const range = RANGES.includes(input.historyRange ?? "") ? input.historyRange! : "1y";
  const toSec = (d?: string) => (d && !Number.isNaN(Date.parse(d)) ? Math.floor(Date.parse(d) / 1000) : undefined);
  const start = toSec(input.startDate), end = toSec(input.endDate);
  const periods: ("annual" | "quarterly")[] = input.financialsPeriod === "quarterly" ? ["quarterly"] : input.financialsPeriod === "both" ? ["annual", "quarterly"] : ["annual"];
  const expirations = Math.max(1, Math.min(50, Math.floor(input.optionExpirations ?? 1)));
  const newsCount = Math.max(1, Math.min(100, Math.floor(input.newsCount ?? 10)));
  const screenerLimit = Math.max(1, Math.min(1000, Math.floor(input.screenerLimit ?? 100)));

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const clients: YahooClient[] = [];
  const pool: YahooClient[] = [];
  const take = () => pool.pop() ?? (() => {
    const c = new YahooClient({ proxyUrl: proxy ? (sid) => proxy.newUrl(sid) : undefined, log: (m) => log.debug(m) });
    clients.push(c);
    return c;
  })();
  async function call<T>(url: string): Promise<T | null> {
    const c = take();
    try {
      return await c.json<T>(url);
    } finally {
      pool.push(c);
    }
  }

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failures = 0;
  const reserved: Record<string, number> = { [EV_QUOTE]: 0, [EV_ROW]: 0 };
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  function reserve(n: number, event: string): number {
    let k = Math.min(n, maxResults - delivered);
    if (isPpe && k > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event) - reserved[event];
      if (room < k) {
        k = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (k > 0) {
      delivered += k;
      reserved[event] += k;
    }
    return k;
  }
  async function deliver(rows: Record<string, unknown>[], event: string) {
    if (!rows.length || done()) return;
    const k = reserve(rows.length, event);
    if (!k) return;
    const now = new Date().toISOString();
    const res = await Actor.pushData(rows.slice(0, k).map((r) => ({ ...r, scrapedAt: now })), event);
    reserved[event] -= k;
    if (res?.eventChargeLimitReached) budgetReached = true;
  }
  const warn = (what: string, err: unknown) => {
    failures++;
    log.warning(`${what}: ${err instanceof Blocked ? "Yahoo kept refusing; try again later" : err instanceof Error ? err.message : err}`);
  };

  // 1. Symbols: listed, searched, and from screeners (screener rows already carry the quote).
  const symbols = new Set<string>((input.symbols ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean));
  const source = new Map<string, string>();
  for (const s of symbols) source.set(s, "symbols");
  for (const q of input.searchQueries ?? []) {
    if (!q.trim()) continue;
    try {
      const r = parseSearch(await call(urls.search(q.trim(), 0, 5)));
      const hit = r.quotes[0];
      if (hit) {
        symbols.add(hit.symbol);
        source.set(hit.symbol, `search: ${q.trim()}`);
        log.info(`"${q.trim()}" -> ${hit.symbol} (${hit.name})`);
      } else log.warning(`No Yahoo symbol found for "${q.trim()}".`);
    } catch (err) {
      warn(`search "${q}"`, err);
    }
  }
  const quoted = new Map<string, Record<string, unknown>>();
  for (const id of input.screeners ?? []) {
    if (!SCREENERS.includes(id)) log.warning(`Unknown screener "${id}"; known ones: ${SCREENERS.join(", ")}.`);
    for (let offset = 0; offset < screenerLimit && !done(); offset += 250) {
      try {
        const r = parseScreener(await call(urls.screener(id, Math.min(250, screenerLimit - offset), offset)));
        if (!r?.quotes.length) break;
        for (const q of r.quotes) {
          if (!q.symbol || symbols.has(q.symbol)) continue;
          symbols.add(q.symbol);
          source.set(q.symbol, `screener: ${r.title ?? id}`);
          quoted.set(q.symbol, q);
        }
        if (r.total != null && offset + 250 >= r.total) break;
      } catch (err) {
        warn(`screener ${id}`, err);
        break;
      }
    }
  }
  if (!symbols.size) throw new Error('Add symbols (e.g. AAPL, BTC-USD, ^GSPC, EURUSD=X), company names to search, or a screener (e.g. day_gainers).');
  log.info(`${symbols.size} symbols: ${[...symbols].slice(0, 20).join(", ")}${symbols.size > 20 ? "…" : ""}`);
  const list = [...symbols];

  // 2. Quotes, 50 symbols per request.
  if (wantQuote) {
    const need = list.filter((s) => !quoted.has(s));
    for (let i = 0; i < need.length && !done(); i += 50) {
      try {
        for (const q of parseQuotes(await call(urls.quote(need.slice(i, i + 50))))) if (q.symbol) quoted.set(q.symbol, q);
      } catch (err) {
        warn("quotes", err);
      }
    }
    const missing = list.filter((s) => !quoted.has(s));
    if (missing.length) log.warning(`Yahoo has no quote for: ${missing.join(", ")}`);
  }

  // 3. Per-symbol work, a few symbols at a time.
  const summary: Record<string, unknown>[] = [];
  async function oneSymbol(sym: string) {
    if (done()) return;
    const stat: Record<string, unknown> = { symbol: sym, source: source.get(sym) };
    const base = { symbol: sym };
    if (wantQuote && quoted.has(sym)) {
      let row: Record<string, unknown> = { dataType: "quote", ...quoted.get(sym) };
      if (include.has("profile")) {
        try {
          const p = parseSummary(await call(urls.summary(sym, SUMMARY_MODULES)));
          if (p) row = { ...row, ...p };
        } catch (err) {
          warn(`${sym} profile`, err);
        }
      }
      await deliver([{ ...row, source: source.get(sym) }], EV_QUOTE);
      stat.quote = true;
    }
    if (include.has("history") && !done()) {
      try {
        const c = parseChart(await call(urls.chart(sym, { range, interval, start, end })));
        if (c) {
          const div = new Map(c.dividends.map((d) => [d.date, d.amount]));
          const spl = new Map(c.splits.map((s) => [s.date, s.ratio]));
          await deliver(c.bars.map((b) => ({ dataType: "history", ...base, ...b, dividend: div.get(String(b.date).slice(0, 10)) ?? null, split: spl.get(String(b.date).slice(0, 10)) ?? null, interval: c.interval, currency: c.currency })), EV_ROW);
          stat.historyBars = c.bars.length;
        }
      } catch (err) {
        warn(`${sym} history`, err);
      }
    }
    if (include.has("financials") && !done()) {
      try {
        const rows = parseTimeseries(await call(urls.timeseries(sym, statementTypes(periods), Math.floor(Date.UTC(2000, 0, 1) / 1000))));
        await deliver(rows.map((r) => ({ dataType: "financials", ...base, ...r })), EV_ROW);
        stat.financialPeriods = rows.length;
      } catch (err) {
        warn(`${sym} financials`, err);
      }
    }
    if (include.has("options") && !done()) {
      try {
        const first = parseOptions(await call(urls.options(sym)));
        if (first) {
          let n = 0;
          await deliver(first.contracts.map((c) => ({ dataType: "option", ...base, underlyingPrice: first.underlyingPrice, ...c })), EV_ROW);
          n += first.contracts.length;
          for (const d of first.expirations.slice(1, expirations)) {
            if (done()) break;
            const more = parseOptions(await call(urls.options(sym, d)));
            if (more) {
              await deliver(more.contracts.map((c) => ({ dataType: "option", ...base, underlyingPrice: more.underlyingPrice, ...c })), EV_ROW);
              n += more.contracts.length;
            }
          }
          stat.optionContracts = n;
        }
      } catch (err) {
        warn(`${sym} options`, err);
      }
    }
    if (include.has("news") && !done()) {
      try {
        const r = parseSearch(await call(urls.search(sym, newsCount, 0)));
        await deliver(r.news.map((n: Record<string, unknown>) => ({ dataType: "news", ...base, ...n })), EV_ROW);
        stat.news = r.news.length;
      } catch (err) {
        warn(`${sym} news`, err);
      }
    }
    summary.push(stat);
  }
  const queue = [...list];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      for (let s = queue.shift(); s && !done(); s = queue.shift()) {
        await oneSymbol(s);
        if (summary.length % 25 === 0) await Actor.setStatusMessage(`${summary.length}/${list.length} symbols, ${delivered} rows.`);
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "max_results" : timeLimited ? "time_limit" : "completed";
  const requests = clients.reduce((n, c) => n + c.requests, 0);
  await Actor.setValue("SUMMARY", { symbols: list.length, rows: delivered, failures, perSymbol: summary.slice(0, 500), requests, sessionSwitches: clients.reduce((n, c) => n + c.rotations, 0), stoppedBecause, finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} rows for ${list.length} symbols (${stoppedBecause}); ${requests} requests.`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && failures) throw new Error("No data could be collected from Yahoo Finance. Try again later.");
  await Actor.exit(delivered > 0 ? `${delivered} rows. ${REVIEW_ASK}` : "No data found for these symbols.");
}
