// One-off: geocoding by query, paging depth, and a non-US search with the request builder.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
import { answerViewport, parseSearch, searchUrl, answerJson } from "../src/maps.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const get = (u: string) => c.fetch(u, {}, (s, b) => (s === 200 ? { ok: b } : { retry: `HTTP ${s}` }));
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
for (const loc of ["Austin, TX", "Berlin, Germany", "10001"]) {
  const b = (await get(searchUrl(loc, 0, 0, 3, 0, "en", "us")))!;
  const a = answerJson(b);
  const places = parseSearch(b);
  // A single-place answer (a city) has its data in a[0][1][0][14].
  const one = a?.[0]?.[1]?.[0]?.[14];
  console.log(loc, "| viewport", JSON.stringify(answerViewport(b)), "| places", places?.length, "| single", one?.[11], one?.[9]?.[2], one?.[9]?.[3], "| bbox?", JSON.stringify(one?.[9]?.[0] ?? null)?.slice(0, 60));
  if (loc === "Austin, TX") save("geocode-austin.txt.gz", b);
}
let total = 0;
for (let off = 0; off < 400; off += 20) {
  const b = (await get(searchUrl("restaurants", 30.2672, -97.7431, 13, off, "en", "us")))!;
  const p = parseSearch(b) ?? [];
  total += p.length;
  if (!p.length) { console.log("restaurants: empty at offset", off); break; }
}
console.log("restaurants total", total);
const de = (await get(searchUrl("Klempner", 52.52, 13.405, 13, 0, "de", "de")))!;
const dp = parseSearch(de)!;
save("search-berlin-de.txt.gz", de);
console.log("Berlin", dp.length, dp.slice(0, 2).map((p) => [p.name, p.address, p.phone, p.phoneInternational, p.category, p.rating, p.reviewsCount, p.openingHours[0]]));
console.log("requests", c.requests, "rotations", c.rotations, "KB", Math.round(c.bytes / 1024));
await Actor.exit();
