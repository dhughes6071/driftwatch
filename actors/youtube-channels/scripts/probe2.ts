import { Actor } from "apify";
import zlib from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { YouTubeClient } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new YouTubeClient({ proxyUrl: (s) => proxy!.newUrl(s), log: console.log });
function* walk(o: any): Generator<any> { if (Array.isArray(o)) for (const x of o) yield* walk(x); else if (o && typeof o === "object") { yield o; for (const v of Object.values(o)) if (v && typeof v === "object") yield* walk(v); } }
for (const h of ["mkbhd", "veritasium"]) {
  const home = JSON.parse(zlib.gunzipSync(readFileSync(new URL(`../test/fixtures/browse-${h}.json.gz`, import.meta.url))).toString());
  const header = [...walk(home)].find((o) => o.pageHeaderViewModel)?.pageHeaderViewModel;
  const desc = header?.description;
  let tok: string | undefined;
  for (const o of walk(desc)) if (o?.continuationCommand?.token) { tok = o.continuationCommand.token; break; }
  console.log(h, "header keys", Object.keys(header ?? {}).join(","), "| desc token?", !!tok);
  if (!tok) continue;
  const about = await c.browse({ continuation: tok });
  writeFileSync(new URL(`../test/fixtures/about-${h}.json.gz`, import.meta.url), zlib.gzipSync(JSON.stringify(about)));
  const a = [...walk(about)].find((o) => o.aboutChannelViewModel)?.aboutChannelViewModel;
  console.log(" about keys:", Object.keys(a ?? {}).join(","));
  console.log(" ", JSON.stringify(a).slice(0, 1500));
}
await Actor.exit();
