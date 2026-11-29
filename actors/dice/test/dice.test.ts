import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { htmlToText, isBlocked, isDiceSearchLink, jobGuid, parseJob, parseSearch, searchUrl } from "../src/dice.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");

test("search page", () => {
  const s = parseSearch(fx("search"))!;
  assert.equal(s.jobs.length, 30);
  assert.deepEqual([s.pageCount, s.total], [1017, 30500]);
  const j = s.jobs[0];
  assert.deepEqual([j.jobId, j.title, j.company], ["bdc6d112-d211-434b-a6eb-ca63ba6bf699", "Senior C++/Python Full Stack Engineer", "Compunnel Inc."]);
  assert.deepEqual([j.employmentType, j.employerType, j.workplaceTypes, j.easyApply], ["Contract", "Direct Hire", ["On-Site"], true]);
  assert.deepEqual([j.city, j.state, j.salary], ["Jersey City", "NJ", "Depends on experience"]);
  assert.equal(j.url, "https://www.dice.com/job-detail/bdc6d112-d211-434b-a6eb-ca63ba6bf699");
  assert.equal(parseSearch("<html></html>"), null);
});

test("job page", () => {
  const d = parseJob(fx("job"))!;
  assert.equal(d.jobId, "bdc6d112-d211-434b-a6eb-ca63ba6bf699");
  assert.match(d.description!, /^Key Responsibilities\nArchitect and develop distributed/);
  assert.ok(d.skills.includes("Python") && d.skills.length > 20);
  assert.deepEqual([d.validThrough, d.postalCode, d.employmentTypeSchema], ["2026-12-29T21:51:40.000Z", "07097", "CONTRACTOR"]);
  assert.equal(parseJob("<html></html>"), null);
});

test("links, filters and text", () => {
  const u = new URL(searchUrl({ keywords: "python", location: "Austin, TX", radius: 25, postedWithinDays: "3", employmentTypes: ["fulltime", "contract"], workplaceTypes: ["remote", "hybrid"], easyApply: true }, 2));
  assert.deepEqual([u.searchParams.get("q"), u.searchParams.get("location"), u.searchParams.get("radius"), u.searchParams.get("filters.postedDate"), u.searchParams.get("filters.employmentType"), u.searchParams.get("filters.workplaceTypes"), u.searchParams.get("filters.easyApply"), u.searchParams.get("page")], ["python", "Austin, TX", "25", "THREE", "FULLTIME|CONTRACTS", "Remote|Hybrid", "true", "2"]);
  assert.equal(isDiceSearchLink("https://www.dice.com/jobs?q=java"), true);
  assert.equal(isDiceSearchLink("https://www.dice.com/companies"), false);
  assert.equal(jobGuid("https://www.dice.com/job-detail/bdc6d112-d211-434b-a6eb-ca63ba6bf699?x=1"), "bdc6d112-d211-434b-a6eb-ca63ba6bf699");
  assert.equal(htmlToText("<p>Java &ndash; IAM&nbsp;dev &#8217;s</p><ul><li>A</li></ul>"), "Java – IAM dev ’s\n- A");
  assert.equal(isBlocked(403, ""), true);
});

test("salary text", async () => {
  const { parseSalary } = await import("../src/dice.ts");
  assert.deepEqual(parseSalary("USD 77,600.00 - 176,000.00 per year"), { salary: "USD 77,600.00 - 176,000.00 per year", salaryMin: 77600, salaryMax: 176000, salaryPeriod: "year" });
  assert.deepEqual(parseSalary("$$80 - $90"), { salary: "$80 - $90", salaryMin: 80, salaryMax: 90, salaryPeriod: "hour" });
  assert.deepEqual(parseSalary("Up to $100,000"), { salary: "Up to $100,000", salaryMin: null, salaryMax: 100000, salaryPeriod: "year" });
  assert.deepEqual(parseSalary("USD69 - USD70"), { salary: "USD69 - USD70", salaryMin: 69, salaryMax: 70, salaryPeriod: "hour" });
  assert.equal(parseSalary("DOE").salary, "Depends on experience");
  assert.equal(parseSalary("Depends on Experience").salaryMin, null);
  assert.equal(parseSalary(null).salary, null);
});
