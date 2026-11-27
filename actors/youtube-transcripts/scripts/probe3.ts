import { Actor } from "apify";
import https from "node:https";
import zlib from "node:zlib";
import { HttpsProxyAgent } from "https-proxy-agent";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const agent = new HttpsProxyAgent(await proxy!.newUrl(`yt${Math.floor(Math.random() * 1e9)}`)) as any;
function req(url: string, body?: unknown) {
  return new Promise<{ s: number; body: string }>((res, rej) => {
    const r = https.request(url, { method: body ? "POST" : "GET", agent, headers: { "user-agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip", "accept-encoding": "gzip", ...(body ? { "content-type": "application/json" } : {}) } }, (x) => {
      const c: Buffer[] = []; x.on("data", (d) => c.push(d)); x.on("end", () => { const raw = Buffer.concat(c); res({ s: x.statusCode ?? 0, body: (x.headers["content-encoding"] ?? "").includes("gzip") ? zlib.gunzipSync(raw).toString() : raw.toString() }); });
    });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
for (const v of (process.argv[2] ?? "jNQXAC9IVRw,dQw4w9WgXcQ,kJQP7kiw5Fk").split(",")) {
  const p = await req("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", { context: { client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30, hl: "en", gl: "US" } }, videoId: v, contentCheckOk: true, racyCheckOk: true });
  const j = JSON.parse(p.body);
  const ct = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  console.log(v, j.playabilityStatus?.status, ct.map((c: any) => `${c.languageCode}/${c.kind ?? "manual"}/${c.name?.runs?.[0]?.text ?? c.name?.simpleText}`).slice(0, 6), "translatable", (j.captions?.playerCaptionsTracklistRenderer?.translationLanguages ?? []).length);
  for (const c of ct.slice(0, 2)) {
    console.log("  baseUrl params:", [...new URL(c.baseUrl).searchParams.keys()].join(","));
    for (const f of ["json3", "srv3", ""]) { const t = await req(c.baseUrl + (f ? `&fmt=${f}` : "")); console.log("   fmt", f || "(default)", t.s, t.body.length, t.body.slice(0, 80).replace(/\n/g, " ")); }
    const tr = await req(c.baseUrl + "&fmt=json3&tlang=es"); console.log("   tlang=es", tr.s, tr.body.length, tr.body.slice(0, 120).replace(/\n/g, " "));
  }
}
await Actor.exit();
