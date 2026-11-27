import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { channelName, pageUrl, parseChannel, parseCount, parsePosts } from "../src/telegram.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("channel names and urls", () => {
  assert.equal(channelName("https://t.me/durov"), "durov");
  assert.equal(channelName("t.me/s/bbcrussian"), "bbcrussian");
  assert.equal(channelName("@telegram"), "telegram");
  assert.equal(channelName("https://t.me/durov/554"), "durov");
  assert.equal(channelName("https://t.me/joinchat/abcdef"), null);
  assert.equal(channelName("https://example.com/durov"), null);
  assert.equal(pageUrl("bbcrussian", 101894, "Москва"), "https://t.me/s/bbcrussian?before=101894&q=%D0%9C%D0%BE%D1%81%D0%BA%D0%B2%D0%B0");
  assert.equal(parseCount("2.14M"), 2140000);
  assert.equal(parseCount("29.7K"), 29700);
});

test("channel header", () => {
  const c = parseChannel(raw("channel-bbcrussian.html.gz"), "bbcrussian")!;
  assert.equal(c.title, "BBC News | Русская служба");
  assert.equal(c.username, "bbcrussian");
  assert.equal(c.subscribers, 389000);
  assert.equal(c.photos, 21800);
  assert.equal(c.links, 63600);
  assert.equal(c.verified, true);
  assert.ok(c.description?.includes("Би-би-си"));
  const d = parseChannel(raw("channel-durov.html.gz"), "durov")!;
  assert.equal(d.subscribers, 9850000);
});

test("posts", () => {
  const ps = parsePosts(raw("channel-bbcrussian.html.gz"));
  assert.equal(ps.length, 20);
  const p = ps.find((x) => x.postId === 101894)!;
  assert.equal(p.url, "https://t.me/bbcrussian/101894");
  assert.equal(p.views, 29700);
  assert.equal(p.edited, true);
  assert.equal(p.date, "2026-11-27T12:29:46.000Z");
  assert.ok(p.text?.startsWith("Reuters: хакеры взломали облачную платформу ВВС США"));
  assert.ok(p.text?.includes("\n"));
  const d = parsePosts(raw("channel-durov.html.gz"));
  const withReactions = d.filter((x) => x.reactions);
  assert.ok(withReactions.length > 0 && withReactions[0].reactions! > 1000);
  assert.ok(d.some((x) => x.paidStars));
  assert.ok(d.some((x) => x.authorSignature === "Pavel Durov"));
  assert.ok(d.some((x) => x.photos.length > 0));
  const p2 = parsePosts(raw("channel-bbcrussian-p2.html.gz"));
  assert.equal(p2.length, 20);
  assert.ok(Math.max(...p2.map((x) => x.postId)) < 101894);
});
