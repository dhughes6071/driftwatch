import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseAdText, textNodes, unescapeJs } from "../src/adtext.ts";

const preview = (n: string) => gunzipSync(readFileSync(new URL(`./fixtures/previews/${n}.js.gz`, import.meta.url))).toString("utf8");

test("search ad with sitelinks and Google's review summary", () => {
  const a = parseAdText(preview("p0"))!;
  assert.equal(a.headline, "HelloFresh Meals - HelloFresh Meal Kit Delivery");
  assert.match(a.description!, /^HelloFresh takes the hassle out of cooking at home\./);
  assert.equal(a.displayUrl, "hellofresh.com");
  assert.deepEqual(a.extras, ["Take the Quiz for 50% Off", "Explore The HelloFresh Menu", "Customize Your Weekly Menu"]);
  assert.match(a.googleReviewSummary!, /^Reviewers highly praise/);
});

test("ad shown with a Sponsored label", () => {
  const a = parseAdText(preview("p4"))!;
  assert.equal(a.headline, "Meals Delivered to Your Door - Home Cooked Meals Made Easy");
  assert.equal(a.description, "Meet your health goals with our biggest menu. Choose from 100+ chef-curated weekly recipes");
  assert.deepEqual(a.extras, []);
  assert.equal(a.googleReviewSummary, null);
});

test("plain search ad, and nothing invented from script code", () => {
  const a = parseAdText(preview("p5"))!;
  assert.equal(a.headline, "HelloFresh Food Delivery - America's #1 Meal-Kit");
  assert.ok(!textNodes(preview("p5")).some((t) => /window\.|function/.test(t)));
  assert.equal(parseAdText("<html><script>var a=1;</script></html>"), null);
});

test("unescaping", () => {
  assert.equal(unescapeJs("\\x3cb\\x3eHi\\x3c\\/b\\x3e \\u00e9"), "<b>Hi</b> é");
});
