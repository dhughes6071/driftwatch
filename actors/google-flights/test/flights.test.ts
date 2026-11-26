import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { encodeTfs, flightsUrl } from "../src/tfs.ts";
import { extractData, parseFlights, parseInsights, localTime, humanDuration } from "../src/parse.ts";
import { buildSearches, clock } from "../src/input.ts";
import { FlightsClient, Blocked } from "../src/client.ts";

const page = (f: string) => extractData(readFileSync(new URL(`./fixtures/${f}.html`, import.meta.url), "utf8"));

test("tfs encodes a search Google understood (the fixtures came from these exact links)", () => {
  const t = encodeTfs([{ date: "2027-01-15", from: "DPS", to: "SIN" }], { adults: 1 }, "economy", "one_way");
  const b = Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  assert.ok(b.includes(Buffer.from("2027-01-15")) && b.includes(Buffer.from("DPS")) && b.includes(Buffer.from("SIN")));
  assert.doesNotMatch(t, /[+/=]/, "base64url without padding");
  assert.match(flightsUrl(t, { currency: "USD", language: "en", market: "US" }), /^https:\/\/www\.google\.com\/travel\/flights\?tfs=.+&hl=en&gl=US&curr=USD$/);
});

test("one-way nonstop page parses", () => {
  const ds = page("oneway-dps-sin");
  const f = parseFlights(ds);
  assert.equal(f.length, 17);
  assert.equal(f[0].isBest, true);
  assert.equal(f[0].airline, "Scoot");
  assert.deepEqual(f[0].flightNumbers, ["TR281"]);
  assert.equal(f[0].price, 54);
  assert.equal(f[0].departAt, "2027-01-15T11:10");
  assert.equal(f[0].arriveAt, "2027-01-15T13:50");
  assert.equal(f[0].totalDurationMinutes, 160);
  assert.equal(f[0].duration, "2 hr 40 min");
  assert.equal(f[0].stops, 0);
  assert.equal(f[0].legs[0].aircraft, "Boeing 787");
  assert.equal(f[0].co2Kg, 114);
  const ins = parseInsights(ds)!;
  assert.deepEqual([ins.priceLevel, ins.lowestPrice, ins.typicalPriceLow, ins.typicalPriceHigh], ["typical", 54, 40, 80]);
  assert.ok(ins.priceHistory.length > 30);
  assert.match(ins.priceHistory[0].date, /^\d{4}-\d{2}-\d{2}$/);
});

test("connecting flights carry layovers and every leg", () => {
  const f = parseFlights(page("oneway-dps-lhr-connecting"));
  const c = f.find((x) => x.stops > 0)!;
  assert.equal(c.airline, "Etihad");
  assert.equal(c.legs.length, 2);
  assert.deepEqual(c.layovers[0], { airport: "AUH", airportName: "Zayed International Airport", city: "Abu Dhabi", durationMinutes: 85 });
  assert.equal(c.legs[0].to, "AUH");
  assert.equal(c.legs[1].from, "AUH");
  assert.equal(c.arriveAirport, "LHR");
});

test("the nonstop filter reached Google, and round trips and business class parse", () => {
  const ns = parseFlights(page("oneway-nyc-lon-business-nonstop"));
  assert.ok(ns.length > 10);
  assert.ok(ns.every((x) => x.stops === 0));
  assert.equal(parseInsights(page("oneway-nyc-lon-business-nonstop"))!.lowestPrice, 2549);
  const rt = parseFlights(page("roundtrip-jfk-lax"));
  assert.equal(rt[0].airline, "Delta");
  assert.equal(rt[0].price, 714);
  assert.equal(parseInsights(page("roundtrip-jfk-lax"))!.priceLevel, "typical"); // $714 inside $330–720
});

test("helpers", () => {
  assert.equal(localTime([2027, 2, 2], [9]), "2027-02-02T09:00");
  assert.equal(humanDuration(440), "7 hr 20 min");
  assert.equal(humanDuration(120), "2 hr");
  assert.equal(extractData("<html>no data</html>"), null);
});

test("search validation", () => {
  const today = "2026-11-26";
  assert.deepEqual(buildSearches({ origin: "jfk", destination: "lax", departureDate: "2027-01-15" }, today), [{ origin: "JFK", destination: "LAX", departureDate: "2027-01-15", returnDate: null }]);
  assert.equal(buildSearches({ routes: [{ origin: "DPS", destination: "SIN", departureDate: "2027-01-15" }, { origin: "SIN", destination: "BKK", departureDate: "2027-01-20", returnDate: "2027-01-25" }] }, today).length, 2);
  assert.throws(() => buildSearches({ origin: "New York", destination: "LAX", departureDate: "2027-01-15" }, today), /3-letter/);
  assert.throws(() => buildSearches({ origin: "JFK", destination: "LAX", departureDate: "2025-01-15" }, today), /in the past/);
  assert.throws(() => buildSearches({ origin: "JFK", destination: "LAX", departureDate: "2027-01-15", returnDate: "2027-01-10" }, today), /before the departure/);
  assert.throws(() => buildSearches({}, today), /Add an origin/);
  assert.equal(clock("6", "x"), 360);
  assert.equal(clock("18:30", "x"), 1110);
  assert.throws(() => clock("25:00", "x"), /06:00/);
});

test("client switches IP on a consent page or a page without data", async () => {
  const sessions: string[] = [];
  let n = 0;
  const get = async () => (++n === 1 ? { status: 302, location: "https://consent.google.com/m", body: "" } : n === 2 ? { status: 200, body: "<html></html>" } : { status: 200, body: "ok-data" });
  const c = new FlightsClient({ proxyUrl: async (s) => (sessions.push(s), "http://p:1"), sleep: async () => {} }, get as any);
  assert.equal(await c.page("u", (h) => h === "ok-data"), "ok-data");
  assert.equal(c.rotations, 2);
  assert.equal(new Set(sessions).size, 3);
  const dead = new FlightsClient({ sleep: async () => {}, maxAttempts: 2 }, (async () => ({ status: 429, body: "" })) as any);
  await assert.rejects(dead.page("u", () => true), Blocked);
});
