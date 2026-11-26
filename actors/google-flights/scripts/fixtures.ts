// One-off: saves real Google Flights pages as test fixtures (through Apify residential proxies).
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
import { encodeTfs, flightsUrl } from "../src/tfs.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], countryCode: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`flfx_${Date.now()}`)) as any;
const get = (url: string) => new Promise<{ s: number; loc: string; body: string }>((res, rej) => https.get(url, { agent, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip", cookie: "SOCS=CAI" } }, (x) => {
  const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, loc: String(x.headers.location ?? ""), body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
}).on("error", rej));
const o = { currency: "USD", language: "en", market: "US" };
const cases: [string, string][] = process.env.ONLY ? [[process.env.ONLY, encodeTfs([{ date: "2027-01-20", from: "DPS", to: "LHR" }], { adults: 1, children: 1 }, "economy", "one_way")]] : [
  ["oneway-dps-sin", encodeTfs([{ date: "2027-01-15", from: "DPS", to: "SIN" }], { adults: 1 }, "economy", "one_way")],
  ["roundtrip-jfk-lax", encodeTfs([{ date: "2027-01-15", from: "JFK", to: "LAX" }, { date: "2027-01-20", from: "LAX", to: "JFK" }], { adults: 2 }, "economy", "round_trip")],
  ["oneway-nyc-lon-business-nonstop", encodeTfs([{ date: "2027-02-01", from: "NYC", to: "LON", maxStops: 0 }], { adults: 1 }, "business", "one_way")],
];
for (const [name, tfs] of cases) {
  const r = await get(flightsUrl(tfs, o));
  console.log(name, r.s, r.loc.slice(0, 120), Math.round(r.body.length / 1024), "KB", "callbacks", (r.body.match(/AF_initDataCallback/g) ?? []).length);
  writeFileSync(new URL(`../test/fixtures/${name}.html`, import.meta.url), r.body);
}
await Actor.exit();
