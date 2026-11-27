import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
import { geocodeAnswer, gridCenters, parseMapsUrl, parseSearch, searchUrl, spanForZoom } from "../src/maps.ts";

const raw = (n: string) => zlib.gunzipSync(readFileSync(new URL(`./fixtures/${n}`, import.meta.url))).toString();

test("search answer -> places", () => {
  const ps = parseSearch(raw("search-p1.txt.gz"))!;
  assert.equal(ps.length, 20);
  const jo = ps.find((p) => p.name.startsWith("Jo's Coffee"))!;
  assert.equal(jo.placeId, "ChIJ1S_Bov20RIYRe7MiR8tYawY");
  assert.equal(jo.address, "1300 S Congress Ave, Austin, TX 78704");
  assert.equal(jo.street, "1300 S Congress Ave");
  assert.equal(jo.neighborhood, "Bouldin Creek");
  assert.equal(jo.countryCode, "US");
  assert.equal(jo.phone, "(512) 852-2300");
  assert.equal(jo.phoneInternational, "+1 512-852-2300");
  assert.equal(jo.website, "https://www.joscoffee.com/south-congress-jos");
  assert.equal(jo.category, "Coffee shop");
  assert.equal(jo.rating, 4.4);
  assert.equal(jo.reviewsCount, 2018);
  assert.equal(jo.lat, 30.2510458);
  assert.equal(jo.timezone, "America/Chicago");
  assert.ok(jo.openingHours.length >= 7 && /AM|PM/.test(jo.openingHours[0].hours));
  assert.ok(Object.keys(jo.attributes).length > 0);
  assert.equal(jo.permanentlyClosed, false);
  assert.ok(jo.googleMapsUrl.endsWith("place_id:ChIJ1S_Bov20RIYRe7MiR8tYawY"));
  assert.equal(parseSearch(raw("search-p2.txt.gz"))!.length, 20);
  const de = parseSearch(raw("search-berlin-de.txt.gz"))!;
  assert.equal(de.length, 20);
  assert.ok(de.some((p) => p.phoneInternational?.startsWith("+49")));
  assert.equal(parseSearch("<html>"), null);
});

test("geocoding a typed location", () => {
  const g = geocodeAnswer(raw("geocode-austin.txt.gz"))!;
  assert.equal(g.name, "Austin");
  assert.ok(Math.abs(g.lat - 30.267) < 0.01 && Math.abs(g.lng + 97.743) < 0.01);
});

test("links, grid and request", () => {
  assert.deepEqual(parseMapsUrl("https://www.google.com/maps/search/dentists/@30.2672,-97.7431,14z?entry=ttu"), { query: "dentists", lat: 30.2672, lng: -97.7431, zoom: 14 });
  assert.deepEqual(parseMapsUrl("https://www.google.com/maps/search/pizza+near+boston"), { query: "pizza near boston" });
  assert.equal(parseMapsUrl("https://example.com/maps/search/x"), null);
  const g = gridCenters(30, -97, 10, 4);
  assert.deepEqual(g[0], { lat: 30, lng: -97 });
  assert.ok(g.length > 15 && g.length < 40);
  const u = new URL(searchUrl("coffee shops", 30.2672, -97.7431, 13, 40, "en", "US"));
  assert.equal(u.searchParams.get("q"), "coffee shops");
  assert.equal(u.searchParams.get("gl"), "us");
  const pb = u.searchParams.get("pb")!;
  assert.ok(pb.startsWith("!1scoffee shops!4m8!1m3!1d"));
  assert.ok(pb.includes("!2d-97.7431!3d30.2672") && pb.includes("!7i20!8i40!10b1"));
  assert.ok(!new URL(searchUrl("x", 0, 0, 13, 0, "en", "us")).searchParams.get("pb")!.includes("!8i"));
  assert.ok(Math.abs(spanForZoom(30.2672, 13.1) - 55135) / 55135 < 0.1);
});
