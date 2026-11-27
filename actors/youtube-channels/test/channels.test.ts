import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { emailsIn, parseAbout, parseChannelSearch, parseCount, parseHeader, parseJoined } from "../src/channels.ts";

const fx = (n: string) => JSON.parse(zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString());

test("channel header", () => {
  const h = parseHeader(fx("browse-mkbhd.json.gz"));
  assert.equal(h.channelId, "UCBJycsmduvYEL83R_U4JriQ");
  assert.equal(h.name, "Marques Brownlee");
  assert.equal(h.handle, "@mkbhd");
  assert.ok(h.avatarUrl?.startsWith("https://yt3."));
  assert.ok(h.aboutToken && h.aboutToken.length > 50);
});

test("About panel", () => {
  const a = parseAbout(fx("about-mkbhd.json.gz"))!;
  assert.equal(a.country, "United States");
  assert.equal(a.subscribers, 21500000);
  assert.equal(a.totalViews, 5924745915);
  assert.equal(a.videoCount, 1869);
  assert.equal(a.joinedDate, "2008-03-21");
  assert.equal(a.channelUrl, "https://www.youtube.com/@mkbhd");
  assert.equal(a.hasHiddenBusinessEmail, true);
  assert.deepEqual(a.links[0], { title: "Twitter", url: "https://twitter.com/MKBHD" });
  assert.deepEqual(emailsIn(a.description), ["business@mkbhd.com"]);
  const v = parseAbout(fx("about-veritasium.json.gz"))!;
  assert.deepEqual(emailsIn(v.description), ["contact@veritasium.com"]);
  assert.equal(parseAbout({}), null);
});

test("channel search and helpers", () => {
  const s = parseChannelSearch(fx("search-channels.json.gz"));
  assert.equal(s.channels.length, 20);
  assert.ok(s.next);
  const c = s.channels[0];
  assert.ok(c.handle?.startsWith("@") && /subscribers/.test(c.subscribersText ?? ""));
  assert.equal(parseCount("1.8K videos"), 1800);
  assert.equal(parseCount("No subscribers"), 0);
  assert.equal(parseJoined("Joined Jul 21, 2010"), "2010-07-21");
  assert.deepEqual(emailsIn("Mail me: Hi@Example.com. or hi@example.com"), ["hi@example.com"]);
});
