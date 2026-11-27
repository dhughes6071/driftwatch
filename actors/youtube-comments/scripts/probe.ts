// One-off probe: YouTube comments through the web client's /next endpoint, via Apify proxies.
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const group = process.argv[3] ?? "RESIDENTIAL";
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: group === "DC" ? undefined : [group], apifyProxyCountry: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`yc${Math.floor(Math.random() * 1e9)}`)) as any;
const WEB = { clientName: "WEB", clientVersion: "2.20261125.00.00", hl: "en", gl: "US" };
let bytes = 0;
function post(path: string, body: unknown) {
  return new Promise<any>((res, rej) => {
    const r = https.request(`https://www.youtube.com/youtubei/v1/${path}?prettyPrint=false`, { method: "POST", agent, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36", "content-type": "application/json", "accept-encoding": "gzip", cookie: "SOCS=CAI", "x-youtube-client-name": "1", "x-youtube-client-version": WEB.clientVersion } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); bytes += raw.length; const t = (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString(); console.log(" ", path, x.statusCode, Math.round(raw.length / 1024) + "KBgz"); try { res(JSON.parse(t)); } catch { res(t); } });
    });
    r.on("error", rej); r.write(JSON.stringify({ context: { client: WEB }, ...(body as object) })); r.end();
  });
}
const save = (n: string, o: unknown) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(JSON.stringify(o)));
const tokens = (o: any, out: { token: string; where: string }[] = [], where = ""): typeof out => {
  if (Array.isArray(o)) o.forEach((x) => tokens(x, out, where));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "continuationCommand" && (v as any).token) out.push({ token: (v as any).token, where }); tokens(v, out, k === "itemSectionRenderer" ? `section:${(o as any)[k].sectionIdentifier}` : k === "sortFilterSubMenuRenderer" ? "sort" : where); }
  return out;
};
const vid = process.argv[2] ?? "UF8uR6Z6KLc";
const next = await post("next", { videoId: vid });
save("next-video.json.gz", next);
const t = tokens(next);
console.log("tokens:", t.map((x) => x.where).join(", "));
const ct = t.find((x) => x.where === "section:comment-item-section")?.token;
const page1 = await post("next", { continuation: ct });
save("comments-page1.json.gz", page1);
const muts = page1.frameworkUpdates?.entityBatchUpdate?.mutations ?? [];
const cps = muts.filter((m: any) => m.payload?.commentEntityPayload).map((m: any) => m.payload.commentEntityPayload);
console.log("comments on page1:", cps.length, "header count:", JSON.stringify(page1).match(/"countText":\{"runs":\[\{"text":"([^"]+)"/)?.[1]);
console.log(JSON.stringify(cps[0]).slice(0, 1200));
const t2 = tokens(page1);
console.log("page1 tokens:", t2.map((x) => x.where).join(", "), t2.length);
const sortTok = t2.filter((x) => x.where === "sort");
console.log("sort tokens", sortTok.length);
await Actor.exit();
console.log("total KB", Math.round(bytes / 1024));
