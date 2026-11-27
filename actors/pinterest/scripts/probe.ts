// One-off probe: Pinterest's public resource API (search, board, user) through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const group = process.argv[2] ?? "DC";
const proxy = await Actor.createProxyConfiguration(group === "DC" ? { useApifyProxy: true } : { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
const res = (name: string, opts: object, src: string) => `https://www.pinterest.com/resource/${name}/get/?source_url=${encodeURIComponent(src)}&data=${encodeURIComponent(JSON.stringify({ options: opts, context: {} }))}`;
const hdr = { accept: "application/json, text/javascript, */*; q=0.01", "x-requested-with": "XMLHttpRequest", "x-pinterest-pws-handler": "www/search/[scope].js" };
for (const [name, url] of [
  ["search", res("BaseSearchResource", { query: "living room ideas", scope: "pins", page_size: 50, bookmarks: [] }, "/search/pins/?q=living%20room%20ideas")],
  ["user", res("UserResource", { username: "marthastewart", field_set_key: "profile" }, "/marthastewart/")],
  ["userpins", res("UserActivityPinsResource", { username: "marthastewart", page_size: 25 }, "/marthastewart/_created/")],
  ["page", "https://www.pinterest.com/search/pins/?q=living%20room%20ideas"],
] as const) {
  const b0 = c.bytes;
  try {
    const body = (await c.fetch(url, { headers: name === "page" ? {} : hdr }, (s, b) => (s === 200 ? { ok: b } : { retry: `HTTP ${s} ${b.slice(0, 80).replace(/\s+/g, " ")}` }))) ?? "";
    save(`${name}.txt.gz`, body);
    let info = "";
    try { const j = JSON.parse(body); const d = j?.resource_response?.data; info = `status ${j?.resource_response?.status} results ${Array.isArray(d?.results) ? d.results.length : Array.isArray(d) ? d.length : d ? Object.keys(d).length + " keys" : "none"} bookmark ${!!j?.resource?.options?.bookmarks?.[0]}`; } catch { info = `html, pins in page: ${(body.match(/"type":"pin"/g) ?? []).length}`; }
    console.log(name, "KB gz", Math.round((c.bytes - b0) / 1024), "raw", Math.round(body.length / 1024), info);
  } catch (e) { console.log(name, "ERR", (e as Error).message); }
}
await Actor.exit();
