// One-off: saves real ad preview scripts as test fixtures (through Apify residential proxies).
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`pv_${Date.now()}`)) as any;
const urls: string[] = JSON.parse(readFileSync(process.argv[2], "utf8"));
let i = 0;
for (const u of urls) {
  const r = await new Promise<{ s: number; n: number; body: string }>((res, rej) => https.get(u, { agent, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", "accept-encoding": "gzip" } }, (x) => {
    const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
  }).on("error", rej));
  console.log(i, r.s, "compressed KB", Math.round(r.n / 1024), "raw KB", Math.round(r.body.length / 1024));
  writeFileSync(new URL(`../test/fixtures/previews/p${i++}.js`, import.meta.url), r.body);
}
await Actor.exit();
