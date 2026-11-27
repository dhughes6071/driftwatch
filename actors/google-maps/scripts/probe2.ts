// One-off probe: the Maps search page's embedded results, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const group = process.argv[2] ?? "DC";
const proxy = await Actor.createProxyConfiguration(group === "DC" ? { useApifyProxy: true } : { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const url = "https://www.google.com/maps/search/coffee+shops/@30.2672,-97.7431,13z?hl=en&gl=us";
const body = await c.fetch(url, {}, (s, b, l) => (s === 200 ? { ok: b } : { retry: `HTTP ${s} ${l ?? ""}` }));
console.log("KB gz", Math.round(c.bytes / 1024), "raw KB", Math.round((body?.length ?? 0) / 1024), "APP_INIT?", body?.includes("APP_INITIALIZATION_STATE"));
writeFileSync(new URL("../test/fixtures/maps-page.html.gz", import.meta.url), zlib.gzipSync(body ?? ""));
const names = [...(body ?? "").matchAll(/\\"(0x[0-9a-f]+:0x[0-9a-f]+)\\",\\"([^\\"]{3,60})\\"/g)].map((m) => m[2]);
console.log("place-like names:", names.length, names.slice(0, 10));
const ph = [...(body ?? "").matchAll(/\(\d{3}\) \d{3}-\d{4}/g)].length; console.log("phone numbers seen", ph);
await Actor.exit();
