// One-off probe: which video details the web /next and /player answers give, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { YouTubeClient } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new YouTubeClient({ proxyUrl: (s) => proxy!.newUrl(s), log: console.log });
const save = (n: string, o: unknown) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(JSON.stringify(o)));
const find = (o: any, key: string): any => { if (Array.isArray(o)) { for (const x of o) { const r = find(x, key); if (r !== undefined) return r; } } else if (o && typeof o === "object") { if (key in o) return o[key]; for (const v of Object.values(o)) { const r = find(v, key); if (r !== undefined) return r; } } return undefined; };
for (const id of (process.argv[2] ?? "UF8uR6Z6KLc,R6yNUnRXZ64").split(",")) {
  const b0 = c.bytes;
  const n = await c.next({ videoId: id });
  console.log(id, "next KB", Math.round((c.bytes - b0) / 1024));
  save(`next-${id}.json.gz`, n);
  const p1 = find(n, "videoPrimaryInfoRenderer"), p2 = find(n, "videoSecondaryInfoRenderer");
  console.log(" dateText", JSON.stringify(p1?.dateText), "| relative", JSON.stringify(p1?.relativeDateText?.simpleText));
  console.log(" views", JSON.stringify(p1?.viewCount?.videoViewCountRenderer?.viewCount));
  console.log(" like", JSON.stringify(find(n, "likeButtonViewModel")?.likeButtonViewModel?.toggleButtonViewModel?.toggleButtonViewModel?.defaultButtonViewModel?.buttonViewModel?.accessibilityText));
  console.log(" owner", JSON.stringify(p2?.owner?.videoOwnerRenderer?.title?.runs?.[0]?.text), JSON.stringify(p2?.owner?.videoOwnerRenderer?.subscriberCountText), "badges", JSON.stringify(p2?.owner?.videoOwnerRenderer?.badges?.map((b: any) => b.metadataBadgeRenderer?.tooltip)));
  console.log(" commentCount", JSON.stringify(find(n, "commentsEntryPointHeaderRenderer")?.commentCount), JSON.stringify(find(n, "engagementPanelTitleHeaderRenderer")?.contextualInfo));
  const dh = find(n, "videoDescriptionHeaderRenderer"); console.log(" descHeader", JSON.stringify(dh?.publishDate), JSON.stringify(dh?.factoid?.map((f: any) => f.factoidRenderer ? [f.factoidRenderer.value?.simpleText, f.factoidRenderer.label?.simpleText] : f.viewCountFactoidRenderer?.factoid?.factoidRenderer?.value?.simpleText)));
  console.log(" hashtags/superTitle", JSON.stringify(p1?.superTitleLink?.runs?.map((r: any) => r.text)));
  const b1 = c.bytes;
  const w = await c.browse({ browseId: "" } as any).catch(() => null);
  void w;
  console.log(" bytes so far", Math.round((c.bytes - b1) / 1024));
}
await Actor.exit();
