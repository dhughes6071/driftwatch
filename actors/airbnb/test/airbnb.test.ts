import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isSearchUrl, listingId, money, parseListing, parseSearch, roomTypeOf, roomUrl, searchUrl } from "../src/airbnb.ts";

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

test("search page: listings, prices, rooms and paging", () => {
  const s = parseSearch(fx("search-filters.html"))!;
  assert.equal(s.listings.length, 18);
  assert.equal(s.cursors.length, 15);
  assert.match(s.totalLabel ?? "", /1,000/);
  const l = s.listings[0];
  assert.equal(l.id, "973289551456243799");
  assert.equal(l.url, "https://www.airbnb.com/rooms/973289551456243799");
  assert.equal(l.name, "Penthouse | Rooftop Pool | Walk to Rainey St.");
  assert.deepEqual([l.bedrooms, l.beds, l.bathrooms], [3, 6, 2]);
  assert.deepEqual([l.rating, l.reviewsCount], [4.99, 119]);
  assert.deepEqual([l.price, l.nights, l.pricePerNight], [674, 2, 337]);
  assert.ok(l.isGuestFavorite);
  assert.ok(l.latitude! > 30 && l.longitude! < -97);
  assert.equal(l.photos.length, 6);
  for (const x of s.listings) assert.ok(x.price! > 0, x.id);
});

test("search page: discounted price and studio", () => {
  const l = parseSearch(fx("search-dates.html"))!.listings[0];
  assert.equal(l.name, "Cozy Clarksville Studio");
  assert.deepEqual([l.price, l.originalPrice], [162, 215]);
  assert.deepEqual(l.priceBreakdown, ["2 nights x $80.80: $161.60"]);
  assert.equal(l.beds, 1);
});

test("listing page: details, ratings, host", () => {
  const d = parseListing(fx("room.html"), "1454618207724429850")!;
  assert.equal(d.name, "Cozy Clarksville Studio");
  assert.equal(d.propertyType, "Entire rental unit");
  assert.equal(d.personCapacity, 2);
  assert.equal(d.bedrooms, 0);
  assert.match(d.description!, /^Welcome to our newly renovated studio/);
  assert.ok(d.amenities.includes("Wifi"));
  assert.ok(d.unavailableAmenities.includes("Washer"));
  assert.ok(d.houseRules.includes("No pets"));
  assert.equal(d.categoryRatings.cleanliness, 5);
  assert.equal(d.reviewsCount, 134);
  assert.equal(d.host.name, "Sangeeta And Chris");
  assert.equal(d.host.id, "6289593");
  assert.ok(d.host.isSuperhost);
  assert.equal(d.host.yearsHosting, 10);
  assert.equal(d.host.responseRate, "96%");
  assert.ok(d.highlights[0].startsWith("In Castle Hill"));
  assert.ok(d.photos.length >= 10);
});

test("links and urls", () => {
  assert.equal(listingId("https://www.airbnb.co.uk/rooms/1454618207724429850?adults=2"), "1454618207724429850");
  assert.equal(listingId("airbnb.com/rooms/plus/12345"), "12345");
  assert.equal(listingId("1454618207724429850"), "1454618207724429850");
  assert.equal(listingId("https://www.airbnb.com/s/Austin/homes"), null);
  assert.ok(isSearchUrl("https://www.airbnb.de/s/Berlin/homes?adults=2"));
  const u = new URL(searchUrl({ location: "Austin, TX", checkIn: "2026-12-10", checkOut: "2026-12-12", adults: 2, roomType: "entire", priceMin: 0, priceMax: 100, currency: "eur", cursor: "abc" }));
  assert.equal(u.pathname, "/s/Austin--TX/homes");
  assert.equal(u.searchParams.get("price_min"), "0");
  assert.equal(u.searchParams.get("room_types[]"), "Entire home/apt");
  assert.equal(u.searchParams.get("currency"), "EUR");
  assert.equal(u.searchParams.get("cursor"), "abc");
  const v = new URL(searchUrl({ url: "https://www.airbnb.de/s/Berlin/homes?adults=2&cursor=old" }));
  assert.equal(v.hostname, "www.airbnb.com");
  assert.equal(v.searchParams.get("cursor"), null);
  assert.equal(v.searchParams.get("adults"), "2");
  assert.match(roomUrl("1", { checkIn: "2026-12-10", checkOut: "2026-12-12" }), /check_in=2026-12-10&check_out=2026-12-12/);
  assert.deepEqual([money("$1,234"), money("€96"), money(null)], [1234, 96, null]);
});

test("room type comes from the property type", () => {
  const seen = ["Entire guesthouse", "Private room in rental unit", "Room in hotel", "Room in boutique hotel", "Shared room in home", "Room in bed and breakfast", "Camper/RV", null];
  assert.deepEqual(seen.map(roomTypeOf), ["entire", "private", "hotel", "hotel", "shared", "private", null, null]);
});
