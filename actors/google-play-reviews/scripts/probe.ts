// One-off probe: Google Play and App Store review endpoints through Apify proxies.
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const group = process.argv[2] ?? "RESIDENTIAL";
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: group === "DC" ? undefined : [group], apifyProxyCountry: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`ar${Math.floor(Math.random() * 1e9)}`)) as any;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function req(url: string, body?: string, headers: Record<string, string> = {}) {
  return new Promise<{ s: number; body: string; n: number; loc?: string }>((res, rej) => {
    const r = https.request(url, { method: body ? "POST" : "GET", agent, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip", ...headers } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ loc: x.headers.location, s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
    });
    r.on("error", rej); if (body) r.write(body); r.end();
  });
}
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
// Google Play reviews (batchexecute UsvDTd), newest, 150 per page
const inner = (token: string | null) => JSON.stringify([null, null, [2, 2, [150, null, token], null, []], ["com.spotify.music", 7]]);
const freq = (token: string | null) => "f.req=" + encodeURIComponent(JSON.stringify([[["UsvDTd", inner(token), null, "generic"]]]));
const g = await req("https://play.google.com/_/PlayStoreUi/data/batchexecute?rpcids=UsvDTd&hl=en&gl=us", freq(null), { "content-type": "application/x-www-form-urlencoded;charset=UTF-8" });
console.log("gp reviews", g.s, "gzKB", Math.round(g.n / 1024), "rawKB", Math.round(g.body.length / 1024), g.body.slice(0, 120).replace(/\n/g, " "));
save("gp-reviews.txt.gz", g.body);
// Google Play details page
const d = await req("https://play.google.com/store/apps/details?id=com.spotify.music&hl=en&gl=us");
console.log("gp details", d.s, "gzKB", Math.round(d.n / 1024), "rawKB", Math.round(d.body.length / 1024), "ds:5?", d.body.includes("key: 'ds:5'"));
save("gp-details.html.gz", d.body);
// Apple RSS reviews
const r = await req("https://itunes.apple.com/us/rss/customerreviews/page=1/id=324684580/sortby=mostrecent/json");
console.log("apple rss", r.s, "gzKB", Math.round(r.n / 1024), "entries", (JSON.parse(r.body || "{}").feed?.entry ?? []).length);
save("apple-rss.json.gz", r.body);
// Apple lookup
const l = await req("https://itunes.apple.com/lookup?id=324684580&country=us");
console.log("apple lookup", l.s, "gzKB", Math.round(l.n / 1024), JSON.parse(l.body).results?.[0]?.trackName);
save("apple-lookup.json.gz", l.body);
// Apple web page -> token for amp-api
let p = await req("https://apps.apple.com/us/app/id324684580");
for (let i = 0; i < 3 && p.s >= 300 && p.s < 400; i++) { const loc = (p as any).loc; console.log("redirect", loc); p = await req(new URL(loc, "https://apps.apple.com").toString()); }
save("apple-page.html.gz", p.body);
let tok = p.body.match(/eyJh[\w-]+\.[\w-]+\.[\w-]+/)?.[0];
const scripts = [...p.body.matchAll(/src="([^"]+\.js)"/g)].map((m) => new URL(m[1], "https://apps.apple.com").toString());
console.log("apple page", p.s, "KB", Math.round(p.body.length / 1024), "scripts", scripts.length, "token in page?", !!tok, "reviews in page?", (p.body.match(/"reviewerName|"userName/g) ?? []).length);
for (const s of scripts) { if (tok) break; const js = await req(s); const m = js.body.match(/eyJh[\w-]+\.[\w-]+\.[\w-]+/); if (m) { tok = m[0]; console.log("token in", s, "jsKB", Math.round(js.n / 1024)); } }
console.log("apple page", p.s, "gzKB", Math.round(p.n / 1024), "token?", !!tok);
if (tok) {
  const a = await req("https://amp-api-edge.apps.apple.com/v1/catalog/us/apps/324684580/reviews?l=en-US&offset=0&limit=20&platform=web&additionalPlatforms=appletv,ipad,iphone,mac", undefined, { authorization: `Bearer ${tok}`, origin: "https://apps.apple.com" });
  const j = JSON.parse(a.body || "{}");
  console.log("amp reviews", a.s, "gzKB", Math.round(a.n / 1024), "n", j.data?.length, "next", j.next);
  save("apple-amp.json.gz", a.body);
}
await Actor.exit();
