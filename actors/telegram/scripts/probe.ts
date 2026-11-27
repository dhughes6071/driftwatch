// One-off probe: Telegram's public channel web preview (t.me/s/<channel>) and paging, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
const get = (u: string, h: Record<string, string> = {}) => c.fetch(u, { headers: h }, (s, b, l) => (s === 200 ? { ok: b } : s >= 300 && s < 400 ? { ok: `REDIRECT ${l}` } : { retry: `HTTP ${s}` }));
for (const ch of ["durov", "telegram", "bbcrussian"]) {
  const b0 = c.bytes;
  const html = (await get(`https://t.me/s/${ch}`)) ?? "";
  const posts = [...html.matchAll(/data-post="([^"]+)"/g)].map((m) => m[1]);
  const title = html.match(/<div class="tgme_channel_info_header_title"><span[^>]*>([^<]+)/)?.[1];
  const counters = [...html.matchAll(/<span class="counter_value">([^<]+)<\/span> <span class="counter_type">([^<]+)<\/span>/g)].map((m) => `${m[1]} ${m[2]}`);
  const views = [...html.matchAll(/<span class="tgme_widget_message_views">([^<]+)<\/span>/g)].map((m) => m[1]);
  const times = [...html.matchAll(/<time datetime="([^"]+)"/g)].map((m) => m[1]);
  console.log(ch, "KB gz", Math.round((c.bytes - b0) / 1024), "raw", Math.round(html.length / 1024), "posts", posts.length, posts.slice(0, 2), "title", title, "counters", counters, "views", views.slice(0, 3), "time", times[0]);
  save(`channel-${ch}.html.gz`, html);
}
// Paging: older posts via ?before=<id>
const first = (await get("https://t.me/s/bbcrussian")) ?? "";
const minId = Math.min(...[...first.matchAll(/data-post="bbcrussian\/(\d+)"/g)].map((m) => Number(m[1])));
const older = (await get(`https://t.me/s/bbcrussian?before=${minId}`)) ?? "";
const ids2 = [...older.matchAll(/data-post="bbcrussian\/(\d+)"/g)].map((m) => Number(m[1]));
console.log("page2 before", minId, "->", ids2.length, "posts, max", Math.max(...ids2), "min", Math.min(...ids2));
save("channel-bbcrussian-p2.html.gz", older);
// Single post embed
const one = (await get("https://t.me/durov/1?embed=1")) ?? "";
console.log("embed post KB", Math.round(one.length / 1024), "has text", one.includes("tgme_widget_message_text"));
// Search inside a channel
const q = (await get("https://t.me/s/bbcrussian?q=%D0%9C%D0%BE%D1%81%D0%BA%D0%B2%D0%B0")) ?? "";
console.log("in-channel search posts", (q.match(/data-post=/g) ?? []).length);
console.log("requests", c.requests, "rotations", c.rotations);
await Actor.exit();
