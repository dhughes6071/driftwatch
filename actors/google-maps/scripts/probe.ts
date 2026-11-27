// One-off probe: the Google Maps search data call (tbm=map), through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { Client } from "../src/client.ts";
await Actor.init();
const group = process.argv[2] ?? "DC";
const proxy = await Actor.createProxyConfiguration(group === "DC" ? { useApifyProxy: true } : { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"], apifyProxyCountry: "US" });
const c = new Client({ proxyUrl: (s) => proxy!.newUrl(s), maxAttempts: 3, log: console.log });
const save = (n: string, s: string) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(s));
// Viewport around Austin, TX; 20 results, offset 0.
const lat = 30.2672, lng = -97.7431, zoom = 13;
const dist = Math.round(156543.03392 * Math.cos((lat * Math.PI) / 180) / 2 ** zoom * 1000);
const pb = `!4m12!1m3!1d${dist}!2d${lng}!3d${lat}!2m3!1f0!2f0!3f0!3m2!1i1280!2i800!4f13.1!7i20!8i0!10b1!12m25!1m5!18b1!30b1!31m1!1b1!34e1!2m4!5m1!6e2!20e3!39b1!10b1!12b1!13b1!16b1!17m1!3e1!20m3!5e2!6b1!14b1!46m1!1b0!96b1!19m4!2m3!1i360!2i120!4i8!20m65!2m2!1i203!2i100!3m2!2i4!5b1!6m6!1m2!1i86!2i86!1m2!1i408!2i240!7m33!1m3!1e1!2b0!3e3!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e10!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e4!1m3!1e9!2b1!3e2!2b1!9b0!15m8!1m7!1m2!1m1!1e2!2m2!1i195!2i195!3i20!22m3!1s!2z!7e81!24m55!1m15!13m7!2b1!3b1!4b1!6i1!8b1!9b1!20b0!18m6!3b1!4b1!5b1!6b1!13b1!14b0!2b1!5m5!2b1!5b1!6b1!7b1!10b1!10m1!8e3!11m1!3e1!14m1!3b0!17b1!20m2!1e3!1e6!24b1!25b1!26b1!29b1!30m1!2b1!36b1!39m3!2m2!2i1!3i1!43b1!52b1!54m1!1b1!55b1!56m1!1b1!65m5!3m4!1m3!1m2!1i224!2i298!72m22!1m8!2b1!5b1!7b1!12m4!1b1!2b1!4m1!1e1!4b1!8m10!1m6!4m1!1e1!4m1!1e3!4m1!1e4!3sother_user_reviews!6m1!1e1!9b1!89b1!90m2!1m1!1e2!98m3!1b1!2b1!3b1!103b1!113b1!114m3!1b1!2m1!1b1!117b1!122m1!1b1!125b0!126b1!127b1!26m4!2m3!1i80!2i92!4i8!30m28!1m6!1m2!1i0!2i0!2m2!1i530!2i800!1m6!1m2!1i1230!2i0!2m2!1i1280!2i800!1m6!1m2!1i0!2i0!2m2!1i1280!2i20!1m6!1m2!1i0!2i780!2m2!1i1280!2i800!34m19!2b1!3b1!4b1!6b1!8m6!1b1!3b1!4b1!5b1!6b1!7b1!9b1!12b1!14b1!20b1!23b1!25b1!26b1!31b1!37m1!1e81!42b1!47m0!49m10!3b1!6m2!1b1!2b1!7m2!1e3!2b1!8b1!9b1!10e2!50m4!2e2!3m2!1b1!3b1!67m3!7b1!10b1!14b1!69i756`;
const url = `https://www.google.com/search?tbm=map&authuser=0&hl=en&gl=us&pb=${encodeURIComponent(pb)}&q=${encodeURIComponent("coffee shops")}&tch=1&ech=1&psi=x`;
const b0 = c.bytes;
const body = await c.fetch(url, {}, (s, b, l) => (s === 200 ? { ok: b } : { retry: `HTTP ${s} ${l ?? ""}` }));
console.log("status ok, KB gz", Math.round((c.bytes - b0) / 1024), "raw KB", Math.round((body?.length ?? 0) / 1024), body?.slice(0, 160).replace(/\n/g, " "));
save("search-coffee.txt.gz", body ?? "");
// Rough check: business names and place ids.
const names = [...(body ?? "").matchAll(/\\"0x[0-9a-f]+:0x[0-9a-f]+\\",\\"([^\\"]{3,60})\\"/g)].map((m) => m[1]);
console.log("names-ish", names.slice(0, 12));
console.log("requests", c.requests, "rotations", c.rotations);
await Actor.exit();
