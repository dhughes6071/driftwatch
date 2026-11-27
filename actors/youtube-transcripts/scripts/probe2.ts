// One-off probe: sizes, reliability, listing routes (channel, playlist, search) via residential proxies.
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
let agent: any;
const fresh = async () => (agent = new HttpsProxyAgent(await proxy!.newUrl(`yt${Math.floor(Math.random() * 1e9)}`)));
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
let bytes = 0;
function req(url: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ s: number; body: string; n: number }>((res, rej) => {
    const r = https.request(url, { method: body ? "POST" : "GET", agent, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip", cookie: "SOCS=CAI", ...(body ? { "content-type": "application/json" } : {}), ...headers } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); bytes += raw.length; res({ s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
    });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const ANDROID = { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en", gl: "US" };
const WEB = { clientName: "WEB", clientVersion: "2.20261125.00.00", hl: "en", gl: "US" };
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
const vids = ["8jPQjjsBbIc", "jNQXAC9IVRw", "dQw4w9WgXcQ", "kJQP7kiw5Fk", "aircAruvnKk", "UF8uR6Z6KLc"];
for (const v of vids) {
  await fresh();
  const t0 = Date.now(); const b0 = bytes;
  try {
    const p = await req("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", { context: { client: ANDROID }, videoId: v, contentCheckOk: true, racyCheckOk: true });
    const j = JSON.parse(p.body);
    const ct = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const en = ct.find((c: any) => c.languageCode === "en" && !c.kind) ?? ct.find((c: any) => c.languageCode?.startsWith("en")) ?? ct[0];
    let tl = "";
    if (en) { const t = await req(en.baseUrl.replace(/&fmt=[^&]*/, "") + "&fmt=json3"); tl = `${t.s} ${Math.round(t.n / 1024)}KBgz`; if (v === vids[0]) { save("timedtext-json3.json.gz", t.body); } }
    if (v === vids[0]) save("player-android.json.gz", p.body);
    console.log(v, p.s, j.playabilityStatus?.status, "player", Math.round(p.n / 1024) + "KBgz", "tracks", ct.length, "title", j.videoDetails?.title?.slice(0, 30), "views", j.videoDetails?.viewCount, "micro?", !!j.microformat, "tt", tl, "total KB", Math.round((bytes - b0) / 1024), Date.now() - t0 + "ms");
  } catch (e) { console.log(v, "ERR", (e as Error).message); }
}
await fresh();
// channel videos tab
const ch = await req("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", { context: { client: WEB }, browseId: "UCYO_jab_esuFRV4b17AJtAw", params: "EgZ2aWRlb3PyBgQKAjoA" });
const chIds = [...new Set([...ch.body.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]))];
console.log("channel browse", ch.s, Math.round(ch.n / 1024) + "KBgz", "ids", chIds.length, "continuation?", ch.body.includes("continuationCommand"));
save("browse-channel.json.gz", ch.body);
// handle resolve
const rs = await req("https://www.youtube.com/youtubei/v1/navigation/resolve_url?prettyPrint=false", { context: { client: WEB }, url: "https://www.youtube.com/@3blue1brown" });
console.log("resolve", rs.s, rs.body.match(/"browseId":"([^"]+)"/)?.[1]);
// playlist
const pl = await req("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false", { context: { client: WEB }, browseId: "VLPLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab" });
console.log("playlist", pl.s, Math.round(pl.n / 1024) + "KBgz", "ids", new Set([...pl.body.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1])).size);
save("browse-playlist.json.gz", pl.body);
// search, videos only
const se = await req("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", { context: { client: WEB }, query: "how to make sourdough", params: "EgIQAQ%3D%3D" });
console.log("search", se.s, Math.round(se.n / 1024) + "KBgz", "ids", new Set([...se.body.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1])).size);
save("search.json.gz", se.body);
console.log("TOTAL KB", Math.round(bytes / 1024));
await Actor.exit();
