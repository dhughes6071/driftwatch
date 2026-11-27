// One-off probe: fetch the page's own preload search link, then page 2 (offset 20).
import { Actor } from "apify";
import zlib from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const pre = readFileSync("/tmp/claude-501/-Users-chaz-michaelmichaels-X402/1d9ac8cd-6f96-4853-854a-4a8f7c3eb63b/scratchpad/maps-preload.txt", "utf8");
writeFileSync(new URL("../test/fixtures/preload-url.txt", import.meta.url), pre);
for (const [name, u] of [["p1", pre], ["p2", pre.replace(/%217i20/, "%217i20%218i20")]] as const) {
  const b0 = c.bytes;
  const body = await c.fetch("https://www.google.com" + u, {}, (s, b, l) => (s === 200 ? { ok: b } : { retry: `HTTP ${s} ${l ?? ""}` }));
  const txt = body ?? "";
  const names = [...txt.matchAll(/\\"(0x[0-9a-f]+:0x[0-9a-f]+)\\",\\"([^\\"]{3,60})\\"/g)].map((m) => m[2]);
  console.log(name, "KB gz", Math.round((c.bytes - b0) / 1024), "raw", Math.round(txt.length / 1024), "names", names.length, names.slice(0, 6));
  writeFileSync(new URL(`../test/fixtures/search-${name}.txt.gz`, import.meta.url), zlib.gzipSync(txt));
}
await Actor.exit();
