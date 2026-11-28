import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { htmlToText, parseArchive, parseComments, parsePost, parsePublications, postRef, publicationBase, urls } from "../src/substack.ts";

const fx = (f: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${f}.json.gz`, import.meta.url))).toString("utf8"));

test("archive and post", () => {
  const a = parseArchive(fx("archive"))!;
  assert.equal(a.posts.length, 12);
  assert.ok(a.nextCursor);
  const p = a.posts[0];
  assert.deepEqual([p.postId, p.slug, p.audience, p.isPaid, p.type], [224972682, "35-premium-tools-free-for-a-yearnow", "everyone", false, "newsletter"]);
  assert.deepEqual([p.likes, p.comments, p.restacks, p.wordCount], [231, 17, 2, 1758]);
  assert.deepEqual(p.authors, ["Lenny Rachitsky"]);
  assert.equal(p.url, "https://www.lennysnewsletter.com/p/35-premium-tools-free-for-a-yearnow");
  assert.ok(a.posts.some((x) => x.isPaid));
  const full = parsePost(fx("post"))!;
  assert.equal(full.postId, 224972682);
  assert.ok(full.text!.length > 1000);
  assert.ok(!/<[a-z]/i.test(full.text!));
  assert.equal(parseArchive({ errors: [] }), null);
});

test("comments and publications", () => {
  const c = parseComments(fx("comments"));
  assert.ok(c.length >= 2);
  assert.deepEqual([c[0].commentId, c[0].author, c[0].authorHandle, c[0].depth, c[0].parentId], [390018719, "danny iskandar", "disk0x", 0, null]);
  const reply = c.find((x) => x.parentId === 390018719)!;
  assert.equal(reply.depth, 1);
  const s = parsePublications(fx("pubsearch"));
  assert.equal(s.publications.length, 20);
  assert.equal(s.more, true);
  assert.deepEqual([s.publications[0].name, s.publications[0].url], ["Today in AI", "https://helloworldhq.substack.com"]);
  const l = parsePublications(fx("leaderboard"));
  assert.equal(l.title, "Top in Technology");
  assert.deepEqual([l.publications[0].name, l.publications[0].url, l.publications[0].paidSubscribers], ["SemiAnalysis", "https://newsletter.semianalysis.com", "Tens of thousands of paid subscribers"]);
});

test("links and text", () => {
  assert.equal(publicationBase("lenny"), "https://lenny.substack.com");
  assert.equal(publicationBase("https://www.lennysnewsletter.com/p/abc?x=1"), "https://www.lennysnewsletter.com");
  assert.equal(publicationBase("noahpinion.substack.com"), "https://noahpinion.substack.com");
  assert.equal(publicationBase("https://substack.com/@lenny"), null);
  assert.deepEqual(postRef("https://www.lennysnewsletter.com/p/how-to-x?utm=1"), { base: "https://www.lennysnewsletter.com", slug: "how-to-x" });
  assert.equal(postRef("https://www.lennysnewsletter.com/about"), null);
  assert.equal(urls.archive("https://a.substack.com", "abc=="), "https://a.substack.com/api/v1/archive?sort=new&limit=25&cursor=abc%3D%3D");
  assert.equal(htmlToText("<p>Hi &amp; bye</p><ul><li>one</li><li>two</li></ul><h2>Next</h2><p>x<br>y</p>"), "Hi & bye\n- one\n- two\nNext\nx\ny");
});
