import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { apiBody, classifyUrl, filterState, isBlocked, parseApi, parseDetails, parseSearchPage, placeUrl, quarters, queryFromLink } from "../src/zillow.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.gz`, import.meta.url))).toString("utf8");

test("search answer: homes for sale", () => {
  const p = parseApi(fx("api.json"))!;
  assert.equal(p.total, 5155);
  assert.ok(p.homes.length >= 500);
  const h = p.homes.find((x) => x.zpid === "70344560")!;
  assert.equal(h.url, "https://www.zillow.com/homedetails/5810-Vasey-Blvd-Austin-TX-78724/70344560_zpid/");
  assert.deepEqual([h.address, h.city, h.state, h.zipcode], ["5810 Vasey Blvd, Austin, TX 78724", "Austin", "TX", "78724"]);
  assert.deepEqual([h.price, h.beds, h.baths, h.livingArea, h.homeType, h.status], [250000, 4, 3, 1952, "SINGLE_FAMILY", "FOR_SALE"]);
  assert.deepEqual([h.taxAssessedValue, h.priceChange, h.priceReduction, h.datePriceChanged], [284890, -10000, "$10,000 (Nov 5)", "2026-11-05"]);
  assert.equal(h.brokerName, "Opendoor Brokerage LLC");
  const ids = p.homes.map((x) => x.zpid).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(parseApi("<html>blocked</html>"), null);
});

test("search answer: rentals and sold", () => {
  const r = parseApi(fx("api-rent.json"))!;
  const b = r.homes.find((x) => x.isBuilding)!;
  assert.equal(b.zpid, null);
  assert.ok(b.buildingName && b.unitCount! > 0 && b.price! > 0 && /\/mo/.test(b.priceText!));
  assert.match(b.url!, /^https:\/\/www\.zillow\.com\/apartments\//);
  assert.ok(r.homes.every((x) => x.status === "FOR_RENT"));
  const s = parseApi(fx("api-sold.json"))!;
  assert.ok(s.homes.filter((x) => x.dateSold).length > 400);
  assert.ok(s.homes.filter((x) => /SOLD/.test(x.status!)).length >= s.homes.length - 2);
});

test("property page", () => {
  const d = parseDetails(fx("detail.html"))!;
  assert.equal(d.home.zpid, "70344560");
  assert.match(d.description!, /^INCREDIBLE BUYER INCENTIVES/);
  assert.deepEqual([d.yearBuilt, d.monthlyHoaFee, d.pricePerSquareFoot, d.mlsId, d.mlsName, d.listingPhone], [2006, 27, 128, "2963894", "Unlock MLS", "(480) 462-5392"]);
  assert.deepEqual(d.priceHistory[0], { date: "2026-11-05", event: null, price: 250000 });
  assert.equal(d.photos.length, 22);
  assert.match(d.photos[0], /-cc_ft_1536\.jpg$/);
  assert.equal(d.facts.hoaFeeTotal, "$81 quarterly");
  assert.deepEqual(d.highlights, ["Fresh interior paint throughout", "Exterior patio", "Accent backsplash"]);
  assert.equal(d.openHouses.length, 3);
  assert.equal(parseDetails("<html></html>"), null);
});

test("search page, links and filters", () => {
  const s = parseSearchPage(fx("search.html"))!;
  assert.deepEqual(s.query.regionSelection, [{ regionId: 10221, regionType: 6 }]);
  assert.equal(s.query.mapBounds.west, -98.090558);
  assert.equal(placeUrl("Austin, TX"), "https://www.zillow.com/homes/Austin-TX_rb/");
  assert.equal(placeUrl("78704"), "https://www.zillow.com/homes/78704_rb/");
  assert.deepEqual(classifyUrl("https://www.zillow.com/homedetails/5810-Vasey-Blvd-Austin-TX-78724/70344560_zpid/?x=1"), { type: "home", zpid: "70344560", url: "https://www.zillow.com/homedetails/5810-Vasey-Blvd-Austin-TX-78724/70344560_zpid/" });
  assert.deepEqual(classifyUrl("zillow.com/austin-tx/rentals/"), { type: "search", url: "https://www.zillow.com/austin-tx/rentals/" });
  assert.equal(classifyUrl("https://www.redfin.com/x"), null);
  const link = `https://www.zillow.com/austin-tx/?searchQueryState=${encodeURIComponent(JSON.stringify({ mapBounds: { west: -98, east: -97, south: 30, north: 31 }, filterState: { fr: { value: true } } }))}`;
  assert.deepEqual(queryFromLink(link)?.filterState, { fr: { value: true } });
  assert.deepEqual(filterState({ listingType: "forRent", maxPrice: 2000, minBeds: 2, homeTypes: ["condo", "townhouse"], sort: "newest" }), {
    sortSelection: { value: "days" }, fr: { value: true }, fsba: { value: false }, fsbo: { value: false }, nc: { value: false }, cmsn: { value: false }, auc: { value: false }, fore: { value: false },
    mp: { max: 2000 }, beds: { min: 2 }, sf: { value: false }, mf: { value: false }, land: { value: false }, apa: { value: false }, manu: { value: false }, apco: { value: false },
  });
  assert.deepEqual((filterState({ listingType: "sold", minPrice: 300000 }) as any).price, { min: 300000 });
  const q = quarters({ west: 0, east: 2, south: 0, north: 2 });
  assert.deepEqual(q[3], { west: 1, east: 2, south: 0, north: 1 });
  assert.match(apiBody({ mapBounds: q[0], regionSelection: [{ regionId: 1, regionType: 6 }] }, {}), /"wants":\{"cat1":\["mapResults"\]\}/);
  assert.equal(isBlocked(403, ""), true);
  assert.equal(isBlocked(200, "<div id=px-captcha>"), true);
  assert.equal(isBlocked(200, "{}"), false);
});
