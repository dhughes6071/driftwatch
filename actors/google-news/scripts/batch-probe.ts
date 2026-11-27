// One-off: decode 10 search results in one batchexecute call, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
import { articleSignature, decodeBody, parseDecoded, parseFeed } from "../src/news.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const feed = parseFeed(zlib.gunzipSync(readFileSync(new URL("../test/fixtures/rss-search.xml.gz", import.meta.url))).toString());
const items = feed.articles.slice(0, 10);
const t0 = Date.now();
const sigs = await Promise.all(items.map(async (a) => {
  let url = `https://news.google.com/rss/articles/${a.articleId}`;
  for (let hop = 0; hop < 3; hop++) {
    let next = "";
    const html = await c.fetch(url, {}, (s, b, l) => (s === 200 ? { ok: b } : s >= 300 && s < 400 && l ? ((next = l), { ok: "" }) : { retry: `HTTP ${s}` }));
    if (!next) return { id: a.articleId, ...articleSignature(html ?? "")! };
    url = new URL(next, url).toString();
  }
  return null;
}));
console.log("sigs", sigs.filter(Boolean).length, Date.now() - t0, "ms", "KB", Math.round(c.bytes / 1024));
const body = await c.fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", { body: decodeBody(sigs as any), headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" } }, (s, b) => (s === 200 ? { ok: b } : { retry: `HTTP ${s}` }));
writeFileSync(new URL("../test/fixtures/decode-batch.txt.gz", import.meta.url), zlib.gzipSync(body!));
const m = parseDecoded(body!);
items.forEach((a, i) => console.log(i, a.source, "->", m.get(i)));
await Actor.exit();
