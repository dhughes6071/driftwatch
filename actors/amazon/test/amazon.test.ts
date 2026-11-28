import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { classifyUrl, fullImage, pageProblem, parseBestsellers, parsePrice, parseProduct, parseSearch, searchUrl } from "../src/amazon.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");
const US = "www.amazon.com";

test("search results", () => {
  const s = parseSearch(fx("search"), US)!;
  assert.equal(s.items.length, 48);
  assert.equal(s.hasNext, true);
  const a = s.items[0];
  assert.equal(a.asin, "B0BLCW7MBR");
  assert.equal(a.url, "https://www.amazon.com/dp/B0BLCW7MBR");
  assert.match(a.title!, /^Cubiker Standing Desk/);
  assert.deepEqual([a.price, a.priceText, a.listPrice, a.rating, a.reviewsCount], [75.99, "$75.99", 89.99, 4.6, 4537]);
  assert.equal(a.image, "https://m.media-amazon.com/images/I/71LP7pOmYoL.jpg");
  assert.equal(s.items[1].boughtPastMonth, 6000);
  assert.ok(!/function|\{/.test(s.items[1].delivery!));
  assert.equal(parseSearch("<html>nothing</html>", US), null);
});

test("product page", () => {
  const p = parseProduct(fx("product"), US)!;
  assert.equal(p.asin, "B0BQPNMXQV");
  assert.equal(p.title, "JBL Vibe Beam - True Wireless Earbuds - Black");
  assert.equal(p.brand, "JBL");
  assert.deepEqual([p.price, p.listPrice, p.currency, p.inStock], [29.95, 49.95, "USD", true]);
  assert.deepEqual([p.soldBy, p.shipsFrom, p.sellerId], ["Amazon.com", "Amazon.com", "ATVPDKIKX0DER"]);
  assert.deepEqual([p.rating, p.reviewsCount, p.boughtPastMonth], [4.2, 41947, 10000]);
  assert.deepEqual(p.ratingHistogram, { "5": 68, "4": 12, "3": 7, "2": 5, "1": 8 });
  assert.equal(p.isAmazonsChoice, true);
  assert.deepEqual(p.bestSellersRank, [{ rank: 50, category: "Electronics" }, { rank: 6, category: "Earbud & In-Ear Headphones" }]);
  assert.deepEqual(p.categories, ["Electronics", "Headphones, Earbuds & Accessories", "Headphones & Earbuds", "Earbud Headphones"]);
  assert.equal(p.features.length, 5);
  assert.equal(p.images.length, 8);
  assert.deepEqual(p.variants.find((v) => v.asin === "B0BQPGJ9LQ")?.values, { Color: "White", Style: "Earbuds" });
  assert.equal(p.attributes["Model Number"], "JBLVBEAMBLKAM");

  const b = parseProduct(fx("book"), US)!;
  assert.equal(b.title, "Project Hail Mary: A Novel");
  assert.deepEqual(b.authors, ["Andy Weir"]);
  assert.deepEqual([b.price, b.listPrice], [19.29, 32]);
  assert.equal(b.isBestSeller, true);
  assert.deepEqual(b.bestSellersRank[0], { rank: 1453, category: "Books" });
  assert.equal(b.attributes.Publisher, "Ballantine Books");
  assert.match(b.description!, /NEW YORK TIMES BESTSELLER/);
});

test("best sellers", () => {
  const b = parseBestsellers(fx("bestsellers"), US)!;
  assert.equal(b.category, "Kitchen & Dining");
  assert.equal(b.items.length, 30);
  assert.equal(b.missing.length, 20);
  assert.equal(b.hasNext, true);
  // Amazon's hidden text says "$4491"; the visible parts say $44.91.
  assert.deepEqual([b.items[0].rank, b.items[0].asin, b.items[0].price, b.items[0].priceText], [1, "B0CP9Z1S51", 44.91, "$44.91"]);
  assert.deepEqual([b.items[0].rating, b.items[0].reviewsCount], [4.7, 208308]);
});

test("links, prices and bot checks", () => {
  assert.deepEqual(classifyUrl("https://www.amazon.de/JBL-Vibe/dp/B0BQPNMXQV/ref=sr_1_1?x=1"), { type: "product", asin: "B0BQPNMXQV", marketplace: "DE" });
  assert.deepEqual(classifyUrl("amazon.co.uk/gp/product/0593135202"), { type: "product", asin: "0593135202", marketplace: "UK" });
  assert.deepEqual(classifyUrl("https://www.amazon.com/Best-Sellers-Kitchen-Dining/zgbs/kitchen/ref=zg_bs_nav_kitchen_0"), { type: "bestsellers", url: "https://www.amazon.com/Best-Sellers-Kitchen-Dining/zgbs/kitchen", marketplace: "US" });
  assert.deepEqual(classifyUrl("https://www.amazon.com/s?k=desk&rh=n%3A1055398&ref=nb_sb_noss"), { type: "search", url: "https://www.amazon.com/s?k=desk&rh=n%3A1055398&ref=nb_sb_noss", marketplace: "US" });
  assert.deepEqual(classifyUrl("https://www.amazon.com/b?node=172282"), { type: "search", url: "https://www.amazon.com/s?rh=n%3A172282", marketplace: "US" });
  assert.equal(classifyUrl("https://www.ebay.com/itm/1"), null);
  const u = new URL(searchUrl(US, { keywords: "standing desk", sort: "price-low", minPrice: 50, maxPrice: 100 }, 3));
  assert.deepEqual([u.searchParams.get("k"), u.searchParams.get("s"), u.searchParams.get("low-price"), u.searchParams.get("high-price"), u.searchParams.get("page")], ["standing desk", "price-asc-rank", "50", "100", "3"]);
  assert.equal(new URL(searchUrl(US, { url: "https://www.amazon.com/s?k=desk&ref=x&qid=1" }, 2)).search, "?k=desk&page=2");
  assert.deepEqual(["$1,299.99", "1.299,99 €", "￥1,980", "R$ 59,90", "€41.18", "£16.99", "USD 25.81", ""].map(parsePrice), [1299.99, 1299.99, 1980, 59.9, 41.18, 16.99, 25.81, null]);
  assert.equal(fullImage("https://m.media-amazon.com/images/I/613+i9dtAML._AC_UY218_.jpg"), "https://m.media-amazon.com/images/I/613+i9dtAML.jpg");
  assert.equal(pageProblem(200, fx("challenge")), "blocked");
  assert.equal(pageProblem(503, "x"), "blocked");
  assert.equal(pageProblem(404, "x"), "not-found");
  assert.equal(pageProblem(200, fx("product")), null);
});
