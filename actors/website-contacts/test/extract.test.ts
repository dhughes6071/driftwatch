import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanEmail, decodeCfEmail, extract, siteKey, startUrl } from "../src/extract.ts";

test("email cleaning and Cloudflare decoding", () => {
  assert.equal(cleanEmail("mailto:Info@Acme.com?subject=Hi"), "info@acme.com");
  assert.equal(cleanEmail("logo@2x.png"), null);
  assert.equal(cleanEmail("abc123@sentry.wixpress.com"), null);
  assert.equal(cleanEmail("your@email.com"), null);
  assert.equal(cleanEmail("noreply@acme.com"), null);
  // "hello@acme.com" XOR 0x2a
  const key = 0x2a;
  const hex = key.toString(16).padStart(2, "0") + [..."hello@acme.com"].map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, "0")).join("");
  assert.equal(decodeCfEmail(hex), "hello@acme.com");
  assert.equal(decodeCfEmail("zz"), null);
});

test("page extraction", () => {
  const html = `<html><head><title>Acme Plumbing | Denver</title><meta property="og:site_name" content="Acme Plumbing">
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Plumber LocalBusiness","name":"Acme Plumbing LLC","telephone":"+1 303-555-0100","email":"office@acmeplumbing.com","address":{"streetAddress":"1 Main St","addressLocality":"Denver","addressRegion":"CO","postalCode":"80202"},"sameAs":["https://www.facebook.com/acmeplumbing","https://www.instagram.com/acmeplumbing/"]}</script></head>
  <body><a href="/contact-us">Contact</a> <a href="https://acmeplumbing.com/about">About us</a> <a href="/blog/post-1">Blog</a>
  <a href="mailto:jobs@acmeplumbing.com">Jobs</a> <a href="tel:+13035550199">Call</a>
  <a href="https://www.facebook.com/sharer.php?u=x">share</a> <a href="https://www.linkedin.com/company/acme-plumbing/">in</a>
  <a href="https://twitter.com/intent/tweet?text=x">tweet</a> <a href="https://x.com/acmeplumb">X</a>
  <p>Write to sales [at] acmeplumbing [dot] com or <span class="__cf_email__" data-cfemail="${(0x11).toString(16) + [..."help@acmeplumbing.com"].map((c) => (c.charCodeAt(0) ^ 0x11).toString(16).padStart(2, "0")).join("")}">[email protected]</span></p>
  <img src="logo@2x.png"><script>var dsn="abcdef0123456789abcdef0123456789@o1.ingest.sentry.io"</script></body></html>`;
  const c = extract(html, "https://acmeplumbing.com/");
  assert.deepEqual(c.emails.sort(), ["help@acmeplumbing.com", "jobs@acmeplumbing.com", "office@acmeplumbing.com", "sales@acmeplumbing.com"]);
  assert.deepEqual(c.phones.sort(), ["+1 303-555-0100", "+13035550199"]);
  assert.deepEqual(c.socials.facebook, ["https://www.facebook.com/acmeplumbing"]);
  assert.deepEqual(c.socials.instagram, ["https://www.instagram.com/acmeplumbing"]);
  assert.deepEqual(c.socials.linkedin, ["https://www.linkedin.com/company/acme-plumbing"]);
  assert.deepEqual(c.socials.x, ["https://x.com/acmeplumb"]);
  assert.deepEqual(c.links.sort(), ["https://acmeplumbing.com/about", "https://acmeplumbing.com/contact-us"]);
  assert.equal(c.org?.name, "Acme Plumbing LLC");
  assert.equal(c.org?.address, "1 Main St, Denver, CO, 80202");
  assert.equal(c.siteName, "Acme Plumbing");
});

test("site keys and start urls", () => {
  assert.equal(siteKey("www.example.com"), "example.com");
  assert.equal(siteKey("shop.example.co.uk"), "example.co.uk");
  assert.equal(startUrl("example.com"), "https://example.com/");
  assert.equal(startUrl("http://example.com/about"), "http://example.com/about");
  assert.equal(startUrl("not a site"), null);
  assert.equal(startUrl("localhost"), null);
});

test("phone de-duplication", async () => {
  const { uniquePhones } = await import("../src/extract.ts");
  assert.deepEqual(uniquePhones(["5126695049", "(512) 669-5049", "+1 512-669-5049", "512-454-5425"]), ["+1 512-669-5049", "512-454-5425"]);
});
