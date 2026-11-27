import { Actor } from "apify";
import { Client } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 2, log: console.log });
for (const u of ["https://www.pinterest.com/pin/e1_AfqPShwjNMJ4K2cnVZIX0_oqSVyHLtBpsvT3nv_x_T5Gf9PQ46LTXQ/", "https://www.pinterest.com/pin/1646302582988484/"]) {
  let st = 0, loc = "";
  await c.fetch(u, {}, (s, b, l) => { st = s; loc = l ?? ""; return { ok: b.length }; }).then((n) => console.log(u.slice(30, 70), st, loc.slice(0, 80), n));
}
const u = await c.fetch(`https://www.pinterest.com/resource/UserResource/get/?source_url=%2Fmarthastewart%2F&data=${encodeURIComponent(JSON.stringify({ options: { username: "marthastewart", field_set_key: "profile" }, context: {} }))}`, { headers: { accept: "application/json", "x-requested-with": "XMLHttpRequest", "x-pinterest-pws-handler": "www/[username].js" } }, (s, b) => (s === 200 ? { ok: JSON.parse(b).resource_response.data } : { retry: `HTTP ${s}` }));
console.log(JSON.stringify({ username: u.username, name: u.full_name, followers: u.follower_count, following: u.following_count, pins: u.pin_count, boards: u.board_count, views: u.profile_views, website: u.website_url, domain: u.domain_url, verified: u.domain_verified, about: (u.about ?? "").slice(0, 50), country: u.country, image: u.image_xlarge_url?.slice(0, 40) }));
await Actor.exit();
