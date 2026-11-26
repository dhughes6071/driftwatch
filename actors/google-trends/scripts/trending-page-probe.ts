// One-off: saves the Trending Now page as a fixture, through Apify residential proxies.
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`tp_${Date.now()}`)) as any;
const geo = process.argv[2] ?? "US", hours = process.argv[3] ?? "24";
const r = await new Promise<{ s: number; body: string; n: number }>((res, rej) => https.get(`https://trends.google.com/trending?geo=${geo}&hours=${hours}&hl=en-US`, { agent, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip" } }, (x) => {
  const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
}).on("error", rej));
console.log("status", r.s, "compressed KB", Math.round(r.n / 1024), "raw KB", Math.round(r.body.length / 1024));
const keys = [...r.body.matchAll(/AF_initDataCallback\(\{key: '([^']+)'[\s\S]*?data:([\s\S]*?), sideChannel/g)].map((m) => [m[1], m[2].length]);
console.log("data blocks:", JSON.stringify(keys));
console.log("i0OFE mentioned:", r.body.includes("i0OFE"), "| WIZ_global_data:", r.body.includes("WIZ_global_data"));
const sid = r.body.match(/"FdrFJe":"([^"]+)"/)?.[1], bl = r.body.match(/"cfb2h":"([^"]+)"/)?.[1], at = r.body.match(/"SNlM0e":"([^"]+)"/)?.[1];
console.log("f.sid?", !!sid, "bl?", bl, "at token?", !!at);
writeFileSync(new URL(`../test/fixtures/trending-page-${geo}.html`, import.meta.url), r.body);
await Actor.exit();
