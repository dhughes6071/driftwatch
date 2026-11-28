import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLASSIFICATIONS, classificationId, fromSearchLink, graphqlRequest, parseDetails, parseSearch, searchUrl } from "../src/seek.ts";

const fx = (f: string) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));

test("search results", () => {
  const s = parseSearch(fx("search.json"), "AU")!;
  assert.equal(s.total, 8087);
  assert.equal(s.jobs.length, 12);
  const j = s.jobs[1];
  assert.equal(j.id, "96156245");
  assert.equal(j.url, "https://au.seek.com/job/96156245");
  assert.equal(j.company, "Department of Health Tasmania");
  assert.equal(j.location, "Hobart TAS");
  assert.equal(j.classification, "Healthcare & Medical");
  assert.equal(j.subClassification, "Nursing - Aged Care");
  assert.deepEqual(j.workTypes, ["Full time"]);
  assert.match(j.salary!, /\$80,524/);
  assert.equal(j.bulletPoints.length, 3);
  assert.equal(s.jobs[0].workArrangement, "Remote");
  assert.equal(parseSearch({ error: "x" }, "AU"), null);
});

test("job details", () => {
  const d = parseDetails(fx("details-questions.json"))!;
  assert.match(d.description!, /^Total Veteran Healthcare is seeking/);
  assert.ok(!/<[a-z]/i.test(d.description!));
  assert.equal(d.status, "Active");
  assert.equal(d.applyOnSeek, true);
  assert.equal(d.advertiserVerified, true);
  assert.equal(d.screeningQuestions.length, 3);
  assert.equal(d.companyIndustry, "Healthcare Services");
  const c = parseDetails(fx("details-company.json"))!;
  assert.equal(c.applyOnSeek, false);
  assert.equal(c.companySize, "1,001-5,000 employees");
  assert.equal(c.companyWebsite, "https://www.aspenmedical.com/");
  assert.deepEqual([c.companyRating, c.companyReviews], [3.7, 47]);
  assert.match(c.description!, /^Digital Health Clinician - Registered Nurse\n\nWork From Home/);
  assert.equal(parseDetails({ data: { jobDetails: null } }), null);
});

test("links, filters and classifications", () => {
  assert.equal(Object.keys(CLASSIFICATIONS).length, 30);
  assert.deepEqual(fromSearchLink("https://www.seek.com.au/registered-nurse-jobs/in-Sydney-NSW?daterange=3&worktype=242"), { country: "AU", filters: { keywords: "registered nurse", where: "Sydney NSW", workType: "242", dateRange: 3 } });
  assert.deepEqual(fromSearchLink("https://www.seek.co.nz/jobs-in-information-communication-technology"), { country: "NZ", filters: { classification: "6281" } });
  assert.equal(fromSearchLink("https://www.indeed.com/jobs?q=x"), null);
  assert.deepEqual(["healthcare", "IT", "trades-services", "xyz"].map(classificationId), ["1211", "6281", "1225", undefined]);
  const u = new URL(searchUrl("NZ", { keywords: "chef", salaryMin: 60000, sortBy: "date", workArrangement: "3" }, 2));
  assert.equal(u.hostname, "nz.seek.com");
  assert.equal(u.searchParams.get("where"), "All New Zealand");
  assert.equal(u.searchParams.get("salaryrange"), "60000-");
  assert.equal(u.searchParams.get("sortmode"), "ListedDate");
  assert.equal(u.searchParams.get("page"), "2");
  const g = graphqlRequest("NZ", "123");
  assert.equal(g.headers["seek-request-country"], "NZ");
  assert.match(g.body, /anz-2/);
});
