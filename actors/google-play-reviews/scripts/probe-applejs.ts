import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyCountry: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`ar${Math.floor(Math.random() * 1e9)}`)) as any;
function req(url: string, headers: Record<string, string> = {}) {
  return new Promise<{ s: number; body: string; n: number }>((res, rej) => {
    https.get(url, { agent, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36", "accept-encoding": "gzip", ...headers } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
    }).on("error", rej);
  });
}
const js = await req("https://apps.apple.com/assets/index~DBPGx4dHI-.js");
import("node:fs").then(f=>f.writeFileSync("/tmp/claude-501/-Users-chaz-michaelmichaels-X402/1d9ac8cd-6f96-4853-854a-4a8f7c3eb63b/scratchpad/apple.js", js.body));
const m = js.body.match(/eyJh[\w-]+\.[\w-]+\.[\w-]+/);
console.log("js", js.s, "gzKB", Math.round(js.n / 1024), "token?", !!m);
if (m) {
  const payload = JSON.parse(Buffer.from(m[0].split(".")[1], "base64url").toString());
  console.log("token exp", new Date(payload.exp * 1000).toISOString(), "iss", payload.iss);
  for (const off of [0, 20, 1000]) {
    const a = await req(`https://amp-api-edge.apps.apple.com/v1/catalog/us/apps/324684580/reviews?l=en-US&offset=${off}&limit=20&platform=web&additionalPlatforms=appletv,ipad,iphone,mac`, { authorization: `Bearer ${m[0]}`, origin: "https://apps.apple.com" });
    const j = JSON.parse(a.body || "{}");
    console.log("amp", off, a.s, "gzKB", Math.round(a.n / 1024), "n", j.data?.length, "next", j.next, j.data?.[0] ? JSON.stringify(j.data[0]).slice(0, 400) : a.body.slice(0, 200));
  }
}
await Actor.exit();
