// One-off probe: Apple's public app feeds (iTunes search and lookup, marketing-tools charts, legacy RSS charts).
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
const get = async (name: string, url: string) => {
  const b0 = c.bytes;
  try {
    const b = (await c.fetch(url, {}, (s, body) => (s === 200 ? { ok: body } : { retry: `HTTP ${s}` }))) ?? "";
    save(`${name}.json.gz`, b);
    console.log(name, "KB", Math.round((c.bytes - b0) / 1024), b.slice(0, 160).replace(/\s+/g, " "));
    return b;
  } catch (e) { console.log(name, "ERR", (e as Error).message); return ""; }
};
const s = JSON.parse(await get("search", "https://itunes.apple.com/search?term=budget%20planner&country=us&entity=software&limit=200") || "{}");
console.log("  search results", s.resultCount, Object.keys(s.results?.[0] ?? {}).join(","));
await get("lookup", "https://itunes.apple.com/lookup?id=324684580,570060128&country=us&entity=software");
const dev = JSON.parse(await get("developer", "https://itunes.apple.com/lookup?id=284882218&entity=software&country=us&limit=200") || "{}");
console.log("  developer apps", dev.resultCount);
const ch = JSON.parse(await get("chart-mt", "https://rss.marketingtools.apple.com/api/v2/us/apps/top-free/100/apps.json") || "{}");
console.log("  marketing-tools chart", ch.feed?.results?.length, Object.keys(ch.feed?.results?.[0] ?? {}).join(","));
const leg = JSON.parse(await get("chart-legacy", "https://itunes.apple.com/us/rss/topgrossingapplications/limit=200/genre=6015/json") || "{}");
console.log("  legacy chart (finance, grossing)", leg.feed?.entry?.length);
await Actor.exit();
