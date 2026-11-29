import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { adIdOf, isSearchLink, keywordUrl, pageUrl, parseAd, parseDate, parsePrice, parseSearch } from "../src/ka.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");

test("search page", () => {
  const s = parseSearch(fx("search"), new Date("2026-11-28T22:55:00Z"))!;
  assert.deepEqual([s.ads.length, s.total, s.lastPage], [27, 862740, 10]);
  const top = s.ads[1];
  assert.deepEqual([top.adId, top.price, top.isTopAd, top.sellerType, top.shopName, top.shippingPossible, top.zip, top.city, top.imageCount], ["3048060913", 849, true, "commercial", "BeoSport Gelsenkirchen", true, "45897", "Gelsenkirchen", 8]);
  const a = s.ads[2];
  assert.deepEqual([a.title, a.price, a.negotiable, a.isTopAd, a.sellerType, a.postedAt], ["Cube Nature SL Fahrrad für Bastler Rahmengröße M Mountainbike", 190, true, false, "private", "2026-11-28T23:48"]);
  assert.match(a.url, /^https:\/\/www\.kleinanzeigen\.de\/s-anzeige\/.+\/3585201913-/);
  assert.equal(parseSearch("<html></html>"), null);
});

test("ad page", () => {
  const d = parseAd(fx("ad"))!;
  assert.equal(d.title, "Kostka Easy Walker MAX FOLD faltbar Laufrad Gehhilfe Laufhilfe");
  assert.match(d.fullDescription!, /^Brandneu von Kostka/);
  assert.deepEqual(d.attributes, { Art: "Herren", Typ: "Cityräder", Zustand: "Neu" });
  assert.deepEqual([d.region, d.postedAt, d.sellerName, d.sellerKind, d.sellerSince], ["Nordrhein-Westfalen - Gelsenkirchen", "2026-11-25", "Peter Baldow", "commercial", "09.01.2016"]);
  assert.equal(d.images.length, 8);
  assert.equal(parseAd("<html></html>"), null);
});

test("links, prices and dates", () => {
  assert.equal(keywordUrl("iPhone 15 Pro"), "https://www.kleinanzeigen.de/s-iphone-15-pro/k0");
  assert.equal(keywordUrl("Fahrräder"), "https://www.kleinanzeigen.de/s-fahrraeder/k0");
  assert.equal(pageUrl("https://www.kleinanzeigen.de/s-iphone-15/k0", 2), "https://www.kleinanzeigen.de/s-seite:2/iphone-15/k0");
  assert.equal(pageUrl("https://www.kleinanzeigen.de/s-fahrraeder/c217", 3, 100, 200), "https://www.kleinanzeigen.de/s-fahrraeder/seite:3/preis:100:200/c217");
  assert.equal(pageUrl("https://www.kleinanzeigen.de/s-fahrraeder/berlin/seite:5/c217l3331", 2), "https://www.kleinanzeigen.de/s-fahrraeder/berlin/seite:2/c217l3331");
  assert.equal(isSearchLink("https://www.kleinanzeigen.de/s-fahrraeder/c217"), true);
  assert.equal(isSearchLink("https://www.kleinanzeigen.de/s-anzeige/x/123-217-1"), false);
  assert.equal(adIdOf("https://www.kleinanzeigen.de/s-anzeige/kostka-easy/3048060913-217-1003"), "3048060913");
  assert.deepEqual(parsePrice("8.490 € VB"), { price: 8490, priceText: "8.490 € VB", negotiable: true, free: false });
  assert.deepEqual(parsePrice("Zu verschenken"), { price: 0, priceText: "Zu verschenken", negotiable: false, free: true });
  assert.equal(parsePrice("12,50 €").price, 12.5);
  assert.equal(parseDate("25.11.2026"), "2026-11-25");
  assert.equal(parseDate("Gestern, 10:05", new Date("2026-11-28T12:00:00Z")), "2026-11-27T10:05");
});
