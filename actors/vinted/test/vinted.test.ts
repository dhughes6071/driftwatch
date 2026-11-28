import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { catalogUrl, classifyUrl, isBlocked, jsonAt, parseCatalog, parseItem } from "../src/vinted.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");

test("catalog page", () => {
  const c = parseCatalog(fx("catalog"), "www.vinted.fr")!;
  assert.deepEqual([c.items.length, c.page, c.totalPages, c.totalItems], [95, 1, 10, 960]);
  const a = c.items[0];
  assert.deepEqual([a.id, a.url, a.title], ["11000879890", "https://www.vinted.fr/items/11000879890-jogging-nike", "Jogging Nike"]);
  assert.deepEqual([a.brand, a.size, a.condition], ["Nike", "XS", "Bon état"]);
  assert.deepEqual([a.price, a.currency, a.totalPrice, a.serviceFee, a.favourites], [4, "EUR", 4.9, 0.9, 23]);
  assert.deepEqual([a.sellerId, a.sellerIsBusiness], ["290916241", false]);
  assert.match(a.image!, /^https:\/\/images1\.vinted\.net\/.*\/f800\//);
  assert.equal(new Set(c.items.map((x) => x.id)).size, 95);
  assert.equal(parseCatalog("<html></html>", "www.vinted.fr"), null);
});

test("item page", () => {
  const d = parseItem(fx("item"))!;
  assert.deepEqual([d.id, d.title, d.description], ["11000879890", "Jogging Nike", "Jogging Nike \nAccro voir photo"]);
  assert.deepEqual([d.brand, d.size, d.condition, d.color, d.category], ["Nike", "XS", "Bon état", "Gris", "Hommes Survêtements"]);
  assert.deepEqual([d.price, d.currency, d.isReserved, d.isClosed, d.canBuy], [4, "EUR", false, false, true]);
  assert.deepEqual([d.sellerId, d.sellerName, d.sellerRating, d.sellerReviews], ["290916241", "mo-tisma", 4.7, 72]);
  assert.deepEqual(d.sellerBadges, ["ACTIVE_LISTER", "SPEEDY_SHIPPING"]);
  assert.ok(d.photos.length >= 1);
});

test("links and helpers", () => {
  assert.deepEqual(classifyUrl("https://www.vinted.co.uk/catalog?search_text=levis&order=newest_first"), { type: "catalog", url: "https://www.vinted.co.uk/catalog?search_text=levis&order=newest_first", site: "UK" });
  assert.deepEqual(classifyUrl("vinted.de/items/123-jacke?referrer=x"), { type: "item", id: "123", url: "https://www.vinted.de/items/123-jacke", site: "DE" });
  assert.equal(classifyUrl("https://www.ebay.com/x"), null);
  const u = new URL(catalogUrl("www.vinted.fr", { text: "nike air", sort: "priceLow", minPrice: 5, maxPrice: 20, conditions: ["newWithTags", "veryGood"] }, 3));
  assert.deepEqual([u.searchParams.get("search_text"), u.searchParams.get("order"), u.searchParams.get("price_from"), u.searchParams.get("price_to"), u.searchParams.get("page")], ["nike air", "price_low_to_high", "5", "20", "3"]);
  assert.deepEqual(u.searchParams.getAll("status_ids[]"), ["6", "2"]);
  assert.equal(new URL(catalogUrl("x", { url: "https://www.vinted.fr/catalog?search_text=a&time=1&page=4" }, 1)).search, "?search_text=a");
  assert.deepEqual(jsonAt('xx{"a":"}{","b":[1,{"c":2}]}yy', 2), { a: "}{", b: [1, { c: 2 }] });
  assert.equal(isBlocked(403, ""), true);
  assert.equal(isBlocked(200, "<title>Just a moment...</title>"), true);
  assert.equal(isBlocked(200, "x".repeat(30_000)), false);
});
