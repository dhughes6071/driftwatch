import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { decodeBody, feedFromLink, locale, parseDecoded, parseFeed, searchUrl, topicUrl, withDates, articleSignature } from "../src/news.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("editions, URLs and date operators", () => {
  assert.deepEqual(locale("US:en"), { hl: "en-US", gl: "US", ceid: "US:en", query: "hl=en-US&gl=US&ceid=US%3Aen" });
  assert.equal(locale("DE:de").hl, "de");
  assert.equal(searchUrl("tesla when:7d", "GB:en"), "https://news.google.com/rss/search?q=tesla%20when%3A7d&hl=en-GB&gl=GB&ceid=GB%3Aen");
  assert.equal(topicUrl("TECHNOLOGY", "US:en"), "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US%3Aen");
  assert.equal(topicUrl("TOP", "US:en"), "https://news.google.com/rss?hl=en-US&gl=US&ceid=US%3Aen");
  assert.equal(feedFromLink("https://news.google.com/topics/CAAqJggKIiBDQkFT?hl=en-US&gl=US&ceid=US%3Aen", "US:en"), "https://news.google.com/rss/topics/CAAqJggKIiBDQkFT?hl=en-US&gl=US&ceid=US%3Aen");
  assert.equal(feedFromLink("https://example.com/topics/x", "US:en"), null);
  assert.equal(withDates("tesla", { when: "7d" }), "tesla when:7d");
  assert.equal(withDates("tesla", { from: "2026-01-01", to: "2026-02-01", when: "7d" }), "tesla after:2026-01-01 before:2026-02-01");
  assert.equal(withDates("tesla", { when: "any" }), "tesla");
});

test("search feed", () => {
  const f = parseFeed(raw("rss-search.xml.gz"));
  assert.equal(f.articles.length, 100);
  const a = f.articles[0];
  assert.ok(a.title && !a.title.endsWith(` - ${a.source}`), "source is stripped from the title");
  assert.ok(a.source && a.sourceUrl?.startsWith("http"));
  assert.ok(a.publishedAt?.startsWith("2026-11"));
  assert.ok(a.googleNewsUrl.startsWith("https://news.google.com/rss/articles/") && a.articleId.startsWith("CBMi"));
  assert.ok(f.articles.every((x) => !/&amp;|&#39;/.test(x.title)));
});

test("topic feed with related coverage", () => {
  const f = parseFeed(raw("rss-topic.xml.gz"));
  assert.ok(f.articles.length > 30);
  assert.match(f.title ?? "", /Technology/);
  const withRelated = f.articles.filter((a) => a.related.length);
  assert.ok(withRelated.length > 0);
  assert.ok(withRelated[0].related[0].title && withRelated[0].related[0].googleNewsUrl.includes("/articles/"));
});

test("link decoding", () => {
  assert.ok(articleSignature(raw("article-page.html.gz")));
  assert.equal(articleSignature("<html></html>"), null);
  const body = decodeURIComponent(decodeBody([{ id: "A", sg: "S", ts: 5 }, { id: "B", sg: "T", ts: 6 }]).slice(6));
  const reqs = JSON.parse(body)[0];
  assert.equal(reqs.length, 2);
  assert.equal(reqs[1][3], "2");
  assert.deepEqual(JSON.parse(reqs[0][1]).slice(2), ["A", 5, "S"]);
  const m = parseDecoded(raw("decode-batch.txt.gz"));
  assert.equal(m.size, 10);
  assert.ok([...m.values()].every((u) => /^https:\/\//.test(u) && !u.includes("news.google.com")));
  assert.equal(parseDecoded(raw("decode.txt.gz")).get(0)?.startsWith("https://www.npr.org/"), true);
});
