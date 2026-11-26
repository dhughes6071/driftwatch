// One-off: saves real Google Trends answers as test fixtures (run through Apify proxies).
import { Actor } from "apify";
import https from "node:https";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`fx_${Date.now()}`)) as any;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
let cookie = "";
const get = (url: string) => new Promise<{ status: number; body: string; sc: string[] }>((res, rej) => {
  https.get(url, { agent, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", ...(cookie ? { cookie } : {}) } }, (x) => {
    const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => res({ status: x.statusCode ?? 0, body: Buffer.concat(c).toString(), sc: (x.headers["set-cookie"] as string[]) ?? [] }));
  }).on("error", rej);
});
const dir = new URL("../test/fixtures/", import.meta.url);
const save = (n: string, s: string) => writeFileSync(new URL(n, dir), s);
cookie = (await get("https://trends.google.com/trends/?geo=US")).sc.map((c) => c.split(";")[0]).join("; ");
for (const [name, items] of [["single", [{ keyword: "air fryer", geo: "US", time: "today 12-m" }]], ["compare", [{ keyword: "air fryer", geo: "", time: "today 3-m" }, { keyword: "instant pot", geo: "", time: "today 3-m" }]]] as const) {
  const ex = await get(`https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=${encodeURIComponent(JSON.stringify({ comparisonItem: items, category: 0, property: "" }))}`);
  console.log(name, "explore", ex.status); save(`explore-${name}.txt`, ex.body);
  const w = JSON.parse(ex.body.slice(ex.body.indexOf("{"))).widgets;
  for (const wd of w) {
    const base = wd.id.replace(/_\d+$/, "");
    const path = ({ TIMESERIES: "multiline", GEO_MAP: "comparedgeo", RELATED_QUERIES: "relatedsearches", RELATED_TOPICS: "relatedsearches" } as any)[base];
    if (!path) continue;
    const d = await get(`https://trends.google.com/trends/api/widgetdata/${path}?hl=en-US&tz=0&req=${encodeURIComponent(JSON.stringify(wd.request))}&token=${wd.token}`);
    console.log(" ", wd.id, d.status); if (d.status === 200) save(`${name}-${wd.id}.txt`, d.body);
  }
}
const rss = await get("https://trends.google.com/trending/rss?geo=US"); console.log("rss", rss.status); save("trending-us.xml", rss.body);
await Actor.exit();
