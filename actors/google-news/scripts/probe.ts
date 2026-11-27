// One-off probe: Google News RSS (search, topic) and decoding article links, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const group = process.argv[2] ?? "DC";
const proxy = await Actor.createProxyConfiguration(group === "DC" ? { useApifyProxy: true } : { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
async function get(url: string): Promise<string | null> {
  for (let hop = 0; hop < 4; hop++) {
    let next = "";
    const r = await c.fetch(url, {}, (s, b, l) => (s === 200 ? { ok: b } : s >= 300 && s < 400 && l ? ((next = l), { ok: "" }) : { retry: `HTTP ${s}` }));
    if (!next) return r;
    console.log("  redirect ->", next.slice(0, 120));
    url = new URL(next, url).toString();
  }
  return null;
}
let b0 = c.bytes;
const rss = (await get("https://news.google.com/rss/search?q=tesla%20when:7d&hl=en-US&gl=US&ceid=US:en"))!;
const items = [...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
console.log("search rss items", items.length, "KB", Math.round((c.bytes - b0) / 1024));
console.log(items[0].slice(0, 900));
save("rss-search.xml.gz", rss);
b0 = c.bytes;
let loc = "";
for (const [h, g] of [["en-US", "US"], ["de", "DE"]]) {
  await c.fetch(`https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=${h}&gl=${g}&ceid=${g}:${h.split("-")[0]}`, {}, (s, b, l) => { console.log("topic", h, s, l); loc = l ?? ""; return { ok: b }; });
}
const topic = (await get(new URL(loc, "https://news.google.com").toString().replace(/hl=de.*/, "hl=en-US&gl=US&ceid=US:en")))!;
console.log("topic items", (topic.match(/<item>/g) ?? []).length, "KB", Math.round((c.bytes - b0) / 1024));
save("rss-topic.xml.gz", topic);
// Decode the first link: article page gives signature + timestamp, then batchexecute Fbv4je.
const link = items[0].match(/<link>([^<]+)<\/link>/)![1];
const id = link.match(/articles\/([^?]+)/)![1];
b0 = c.bytes;
const page = (await get(`https://news.google.com/rss/articles/${id}`))!;
const sg = page.match(/data-n-a-sg="([^"]+)"/)?.[1], ts = page.match(/data-n-a-ts="([^"]+)"/)?.[1];
console.log("article page KB", Math.round((c.bytes - b0) / 1024), "sg?", !!sg, "ts", ts);
save("article-page.html.gz", page);
b0 = c.bytes;
const inner = JSON.stringify(["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts), sg]);
const body = "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", inner]]]));
const dec = await c.fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", { body, headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" } }, (s, b) => (s === 200 ? { ok: b } : { retry: `HTTP ${s}` }));
console.log("decode KB", Math.round((c.bytes - b0) / 1024), dec?.slice(0, 300));
save("decode.txt.gz", dec ?? "");
console.log("requests", c.requests, "rotations", c.rotations);
await Actor.exit();
