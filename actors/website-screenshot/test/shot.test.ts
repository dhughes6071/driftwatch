import { test } from "node:test";
import assert from "node:assert/strict";
import { COOKIE_SELECTORS, hideCss, looksBlocked, normalizeUrl, recordKey } from "../src/shot.ts";

test("urls and keys", () => {
  assert.equal(normalizeUrl("example.com"), "https://example.com/");
  assert.equal(normalizeUrl(" http://a.b/x?y=1 "), "http://a.b/x?y=1");
  assert.equal(normalizeUrl("not a url"), null);
  assert.equal(normalizeUrl("ftp://a.b/"), null);
  const k = recordKey("https://www.example.com/pricing/plans?x=1", "png");
  assert.match(k, /^example-com-pricing-plans-[0-9a-f]{8}\.png$/);
  assert.notEqual(recordKey("https://a.com/", "png", "mobile"), recordKey("https://a.com/", "png", "desktop"));
  assert.ok(/^[a-zA-Z0-9.-]+$/.test(recordKey("https://例え.jp/パス", "jpg")));
});

test("hiding css and bot checks", () => {
  const css = hideCss(["#a", " ", ".b c"]);
  assert.equal(css.split("\n").length, 2);
  assert.match(css, /#a \{ display: none !important;/);
  assert.ok(COOKIE_SELECTORS.includes("#onetrust-consent-sdk"));
  assert.equal(looksBlocked("Just a moment...", 503), true);
  assert.equal(looksBlocked("Pricing | Acme", 200), false);
  assert.equal(looksBlocked("Home", 403), true);
});

import { isTracker } from "../src/shot.ts";
test("trackers", () => {
  assert.equal(isTracker("https://www.google-analytics.com/g/collect?v=2"), true);
  assert.equal(isTracker("https://static.hotjar.com/c/hotjar.js"), true);
  assert.equal(isTracker("https://www.google.com/"), false);
  assert.equal(isTracker("https://cdn.example.com/app.js"), false);
});
