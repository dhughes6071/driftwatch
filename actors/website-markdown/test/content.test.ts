import { test } from "node:test";
import assert from "node:assert/strict";
import { globToRegex, movedScope, pageContent, parseSitemap, robotsAllows, scopePath, sitemapsInRobots } from "../src/content.ts";

const PAGE = `<!doctype html><html lang="en"><head><title>Pricing | Acme</title>
<meta name="description" content="Plans and prices."><meta property="og:title" content="Acme pricing">
<link rel="canonical" href="/pricing"></head><body>
<nav><a href="/">Home</a><a href="/docs">Docs</a></nav>
<div class="cookie-banner">We use cookies <button>OK</button></div>
<main><h1>Pricing</h1><h2 id="plans">Plans<a href="#plans"></a></h2>
<p>Our <strong>Pro</strong> plan costs $10 a month. See the <a href="/docs/billing">billing docs</a>.</p>
<table><thead><tr><th>Plan</th><th>Price</th></tr></thead><tbody><tr><td>Free</td><td>$0</td></tr><tr><td>Pro</td><td>$10</td></tr></tbody></table>
<img src="/img/chart.png" alt="Usage chart"><ul><li>Unlimited users</li><li>Email support</li></ul></main>
<footer>© Acme <a href="mailto:hi@acme.test">hi@acme.test</a></footer><script>var x=1</script></body></html>`;

test("page to markdown: metadata, boilerplate removed, tables, absolute links", () => {
  const c = pageContent(PAGE, "https://acme.test/pricing?ref=x", { mode: "main" });
  assert.equal(c.title, "Pricing | Acme");
  assert.equal(c.description, "Plans and prices.");
  assert.equal(c.languageCode, "en");
  assert.equal(c.canonicalUrl, "https://acme.test/pricing");
  assert.equal(c.openGraph.title, "Acme pricing");
  assert.ok(c.links.includes("https://acme.test/docs/billing"));
  assert.ok(c.links.includes("https://acme.test/docs"), "links are read before nav is removed");
  assert.ok(!c.links.some((l) => l.startsWith("mailto")));
  assert.match(c.markdown, /^# Pricing/m);
  assert.match(c.markdown, /## Plans\n/);
  assert.ok(!c.markdown.includes("](#plans)"), "empty anchor links dropped");
  assert.match(c.markdown, /\*\*Pro\*\* plan costs \$10/);
  assert.match(c.markdown, /\[billing docs\]\(https:\/\/acme\.test\/docs\/billing\)/);
  assert.match(c.markdown, /\| Plan \| Price \|/);
  assert.match(c.markdown, /!\[Usage chart\]\(https:\/\/acme\.test\/img\/chart\.png\)/);
  assert.match(c.markdown, /- Unlimited users/);
  for (const junk of ["cookies", "Home", "var x", "©"]) assert.ok(!c.markdown.includes(junk), junk);
  assert.ok(c.text.includes("Pro plan costs $10 a month."));
});

test("readability mode keeps the article", () => {
  const body = "<p>" + "Real article text about crawling websites. ".repeat(30) + "</p>";
  const c = pageContent(`<html><body><div class="sidebar"><a href="/x">Related</a></div><article><h1>Crawling</h1>${body}</article></body></html>`, "https://a.test/");
  assert.match(c.markdown, /Real article text/);
  assert.ok(c.text.length > 500);
});

test("robots.txt rules", () => {
  const ok = robotsAllows("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nDisallow: /*.pdf$\nAllow: /admin/public\nSitemap: https://a.test/sm.xml");
  assert.equal(ok("/"), true);
  assert.equal(ok("/admin/x"), false);
  assert.equal(ok("/admin/public/page"), true);
  assert.equal(ok("/files/a.pdf"), false);
  assert.equal(ok("/files/a.pdf?x=1"), true);
  assert.deepEqual(sitemapsInRobots("Sitemap: https://a.test/sm.xml\nsitemap:https://a.test/b.xml"), ["https://a.test/sm.xml", "https://a.test/b.xml"]);
  assert.equal(robotsAllows("")("/anything"), true);
});

test("sitemaps and globs", () => {
  assert.deepEqual(parseSitemap("<urlset><url><loc>https://a.test/x?a=1&amp;b=2</loc></url><url><loc><![CDATA[https://a.test/y]]></loc></url></urlset>"), { urls: ["https://a.test/x?a=1&b=2", "https://a.test/y"], index: false });
  assert.equal(parseSitemap("<sitemapindex><sitemap><loc>https://a.test/s1.xml</loc></sitemap></sitemapindex>").index, true);
  const g = globToRegex("https://a.test/blog/**");
  assert.ok(g.test("https://a.test/blog/2026/post"));
  assert.ok(!g.test("https://a.test/about"));
  const one = globToRegex("https://a.test/docs/*");
  assert.ok(one.test("https://a.test/docs/intro"));
  assert.ok(!one.test("https://a.test/docs/a/b"));
});

test("a start page that moved keeps its new folder in scope", () => {
  assert.deepEqual(["/docs/", "/docs/index.html", "/docs", "/a/page.html", "/"].map(scopePath), ["/docs", "/docs", "/docs", "/a", "/"]);
  assert.equal(movedScope("https://docs.apify.com/academy/web-scraping-for-beginners", "https://docs.apify.com/academy/scraping-basics-javascript"), "/academy/scraping-basics-javascript");
  assert.equal(movedScope("http://example.com/docs", "https://www.example.com/docs/"), null, "same folder");
  assert.equal(movedScope("https://example.com/old", "https://example.com/"), null, "sent to the home page");
  assert.equal(movedScope("https://example.com/docs", "https://login.other.com/docs2"), null, "another site");
});
