// One-off probe: channel About panel (aboutChannelViewModel) and channel search, through Apify proxies.
import { Actor } from "apify";
import zlib from "node:zlib";
import { writeFileSync } from "node:fs";
import { YouTubeClient } from "../src/client.ts";
await Actor.init();
const proxy = await Actor.createProxyConfiguration({ useApifyProxy: true });
const c = new YouTubeClient({ proxyUrl: (s) => proxy!.newUrl(s), log: console.log });
const save = (n: string, o: unknown) => writeFileSync(new URL(`../test/fixtures/${n}`, import.meta.url), zlib.gzipSync(JSON.stringify(o)));
function* walk(o: any): Generator<any> { if (Array.isArray(o)) for (const x of o) yield* walk(x); else if (o && typeof o === "object") { yield o; for (const v of Object.values(o)) if (v && typeof v === "object") yield* walk(v); } }
for (const handle of ["@mkbhd", "@veritasium"]) {
  const id = await c.resolveChannel(`https://www.youtube.com/${handle}`);
  const b0 = c.bytes;
  const home = await c.browse({ browseId: id! });
  save(`browse-${handle.slice(1)}.json.gz`, home);
  let tok: string | undefined;
  for (const o of walk(home)) {
    const t = o?.continuationCommand?.token;
    if (t && JSON.stringify(o).length < 2000 && /about|engagement/i.test(JSON.stringify(o))) { tok = t; break; }
  }
  // Fallback: any continuation token inside a showEngagementPanelEndpoint
  if (!tok) for (const o of walk(home)) if (o?.showEngagementPanelEndpoint) { for (const x of walk(o)) if (x?.continuationCommand?.token) { tok = x.continuationCommand.token; break; } if (tok) break; }
  console.log(handle, id, "home KB", Math.round((c.bytes - b0) / 1024), "about token?", !!tok);
  if (tok) {
    const about = await c.browse({ continuation: tok });
    save(`about-${handle.slice(1)}.json.gz`, about);
    for (const o of walk(about)) if (o?.aboutChannelViewModel) { const a = o.aboutChannelViewModel; console.log(" keys:", Object.keys(a).join(",")); console.log(" ", JSON.stringify({ subs: a.subscriberCountText, views: a.viewCountText, videos: a.videoCountText, joined: a.joinedDateText, country: a.country, url: a.canonicalChannelUrl, links: (a.links ?? []).length, email: a.signInForBusinessEmail ? "hidden" : undefined }).slice(0, 600)); break; }
  }
}
const se = await c.search({ query: "home cooking", params: "EgIQAg==" });
save("search-channels.json.gz", se);
const chans = [...walk(se)].filter((o) => o.channelRenderer).map((o) => o.channelRenderer);
console.log("channel search", chans.length, chans[0] ? JSON.stringify({ id: chans[0].channelId, t: chans[0].title, subs: chans[0].subscriberCountText, vids: chans[0].videoCountText, handle: chans[0].subscriberCountText }).slice(0, 300) : "", "| lockups:", [...walk(se)].filter((o) => o.lockupViewModel).length);
console.log("requests", c.requests, "KB", Math.round(c.bytes / 1024));
await Actor.exit();
