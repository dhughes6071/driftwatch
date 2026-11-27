// One-off probe: which YouTube transcript routes work through Apify residential proxies.
import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`yt_${Date.now()}`)) as any;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
function req(url: string, opts: { method?: string; body?: string; headers?: Record<string, string> } = {}) {
  return new Promise<{ s: number; body: string; n: number }>((res, rej) => {
    const r = https.request(url, { method: opts.method ?? "GET", agent, headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", "accept-encoding": "gzip", cookie: "SOCS=CAI", ...opts.headers } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, n: raw.length, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
    });
    r.on("error", rej); if (opts.body) r.write(opts.body); r.end();
  });
}
const id = process.argv[2] ?? "8jPQjjsBbIc";
const w = await req(`https://www.youtube.com/watch?v=${id}&hl=en`);
console.log("watch", w.s, "KB", Math.round(w.n / 1024), "/", Math.round(w.body.length / 1024));
const key = w.body.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
const visitor = w.body.match(/"VISITOR_DATA":"([^"]+)"/)?.[1];
const cver = w.body.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1];
const tparams = w.body.match(/"getTranscriptEndpoint":\{"params":"([^"]+)"/)?.[1];
const tracks = [...w.body.matchAll(/"baseUrl":"(https:\\\/\\\/www\.youtube\.com\\\/api\\\/timedtext[^"]+)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
console.log({ key: !!key, visitor: !!visitor, cver, tparams: !!tparams, tracks: tracks.length, playability: w.body.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/)?.[1] });
if (tracks[0]) {
  const t = await req(tracks[0] + "&fmt=json3");
  console.log("timedtext json3", t.s, t.body.length, t.body.slice(0, 150));
}
if (tparams && key) {
  const g = await req(`https://www.youtube.com/youtubei/v1/get_transcript?key=${key}&prettyPrint=false`, { method: "POST", headers: { "content-type": "application/json", "x-goog-visitor-id": visitor ?? "" }, body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: cver, hl: "en", gl: "US", visitorData: visitor } }, params: tparams }) });
  console.log("get_transcript", g.s, g.body.length, (g.body.match(/"snippet":\{"runs":\[\{"text":"([^"]*)"/g) ?? []).slice(0, 3));
}
for (const [name, ver, extra] of [["ANDROID", "20.10.38", { androidSdkVersion: 30 }], ["IOS", "20.10.4", { deviceModel: "iPhone16,2" }], ["WEB_EMBEDDED_PLAYER", "1.20250101.00.00", {}]] as const) {
  const p = await req(`https://www.youtube.com/youtubei/v1/player?prettyPrint=false`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ context: { client: { clientName: name, clientVersion: ver, hl: "en", gl: "US", ...extra } }, videoId: id }) });
  const j = JSON.parse(p.body || "{}");
  const ct = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  let tt = "";
  if (ct[0]) { const t = await req(ct[0].baseUrl + "&fmt=json3"); tt = `${t.s} len ${t.body.length}`; }
  console.log("player", name, p.s, j.playabilityStatus?.status, j.playabilityStatus?.reason ?? "", "tracks", ct.length, ct.map((c: any) => c.languageCode + (c.kind ? "(" + c.kind + ")" : "")).join(","), "timedtext:", tt);
}
await Actor.exit();
