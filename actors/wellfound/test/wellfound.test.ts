import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { classifyUrl, htmlToText, isBlocked, parseCompany, parseCompensation, parseSearch, searchUrl, withPage } from "../src/wellfound.ts";

const fx = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8");

test("search page", () => {
  const s = parseSearch(fx("role-location"))!;
  assert.deepEqual([s.totalJobs, s.totalCompanies, s.pageCount, s.page, s.jobs.length], [935, 357, 18, 1, 36]);
  const j = s.jobs[0];
  assert.deepEqual([j.jobId, j.title, j.url], ["4240814", "Software Engineer — Platform", "https://wellfound.com/jobs/4240814-software-engineer-platform"]);
  assert.deepEqual([j.jobType, j.remote, j.remotePolicy, j.locations[0], j.yearsExperienceMin], ["full-time", false, "onsite", "San Francisco", 3]);
  assert.deepEqual([j.salaryMin, j.salaryMax, j.salaryCurrency, j.equityMin, j.equityMax], [330000, 410000, "$", 0.25, 0.7]);
  assert.equal(j.postedAt, "2026-11-22T23:08:56.000Z");
  assert.match(j.description!, /Tasklet is building AI employees/);
  assert.deepEqual([j.companyName, j.companySize, j.companyStage, j.companyUrl], ["Tasklet", "11-50", "Growth Stage", "https://wellfound.com/company/tasklet"]);
  assert.ok(j.companyBadges.includes("YC Funded"));
  assert.equal(parseSearch(fx("page2"))!.page, 2);
  const r = parseSearch(fx("role-remote"))!;
  assert.equal(r.totalJobs, 2109);
  assert.ok(r.jobs.every((x) => x.remote));
  assert.equal(parseSearch("<html></html>"), null);
});

test("company page", () => {
  const c = parseCompany(fx("company-jobs"))!;
  assert.deepEqual([c.company.companyWebsite, c.company.companyDomain, c.company.companyTotalRaised, c.company.companyOpenJobs], ["https://tasklet.ai", "tasklet.ai", 33000000, 5]);
  assert.equal(c.company.companyLinkedIn, "https://www.linkedin.com/company/taskletai/");
  assert.deepEqual(c.company.companyMarkets, ["Artificial Intelligence", "Productivity Software"]);
  assert.equal(c.jobs.length, 5);
  assert.equal(c.jobs[0].roleCategory, "Engineering");
  assert.ok(!/<li>/.test(c.jobs[0].description!));
});

test("links, compensation and text", () => {
  assert.equal(searchUrl("Software Engineer", "San Francisco"), "https://wellfound.com/role/l/software-engineer/san-francisco");
  assert.equal(searchUrl("Product Designer", "remote", 3), "https://wellfound.com/role/r/product-designer?page=3");
  assert.equal(searchUrl("Data Scientist", undefined), "https://wellfound.com/role/data-scientist");
  assert.equal(searchUrl(undefined, "New York"), "https://wellfound.com/location/new-york");
  assert.deepEqual(classifyUrl("https://wellfound.com/company/tasklet/people"), { type: "company", slug: "tasklet", url: "https://wellfound.com/company/tasklet/jobs" });
  assert.deepEqual(classifyUrl("angel.co/role/l/designer/london?page=2"), { type: "search", url: "https://wellfound.com/role/l/designer/london" });
  assert.equal(classifyUrl("https://www.linkedin.com/jobs"), null);
  assert.equal(withPage("https://wellfound.com/role/designer", 4), "https://wellfound.com/role/designer?page=4");
  assert.deepEqual(parseCompensation("€60k – €80k • No equity"), { salaryText: "€60k – €80k", salaryMin: 60000, salaryMax: 80000, salaryCurrency: "€", equityText: "No equity", equityMin: null, equityMax: null });
  assert.equal(parseCompensation("₹15L – ₹25L").salaryCurrency, "₹");
  assert.equal(htmlToText("<ul>\n<li>\nA.</li>\n<li>\nB &amp; C.</li>\n</ul>\n"), "- A.\n- B & C.");
  assert.equal(isBlocked(200, "<html><head><title>Security Check | Wellfound</title>"), true);
  assert.equal(isBlocked(200, "<html><head><title>Jobs</title>"), false);
});
