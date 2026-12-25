# Release checklist: Company Career Site Jobs 0.7

**Released 25 Dec 2026** as build 0.7.6, before the crawl in step 1 below, at the owner's request.

## What changes for customers

- A search that names no companies reads the daily index (1.6M+ jobs, 16,000+ companies) instead of
  scanning 3,584 boards. Named companies are still read live.
- **Broad searches return many more jobs, so they can cost more.** "accountant" returned 255 jobs on
  0.6.14 and 4,234 on 0.7.5. `maxJobs` (default 1,000 = $1.50) is the cap. This affects anyone running
  a broad search regularly without "only new jobs".
- Existing "only new jobs" schedules over the built-in list stay on the same live boards. Their first
  run may deliver, and bill, jobs from boards that were being refused, up to `maxJobs`.
- Live scans keep to Greenhouse's limit (500 requests a minute): about 5 minutes instead of 30 seconds.
- New inputs: `platforms`, `maxJobsPerCompany`, `liveScan`. New columns on index rows: company name,
  country, workplace type, additional locations.

## Beta checks on 0.7.5 (Apify, 25 Dec)

| Check | Result |
|---|---|
| Broad search, index | 4,234 jobs in 13 s |
| Live scan, all boards | 380 jobs in 4 min 47 s, $0.03 platform cost; 260 of 272 known Greenhouse jobs (0.6.14: 157) |
| Live scan with a 2-minute limit | Stops cleanly, delivers 297 jobs, says it was cut short |
| Live scan that fills up early | 300 jobs in 12 s, no waiting |
| Three named companies | 100 jobs from all three in 12 s |
| 256 MB memory | 200 jobs in 9 s |
| Only new jobs, run twice | 43 jobs, then 0 |

The index returned 228 of the 272 known Greenhouse jobs, because it is still missing boards the crawler
lost from 15 to 25 Dec.

## Before releasing

1. The nightly crawl after 25 Dec has run and most Greenhouse boards loaded: about 1,970 of 2,114
   (it was 941). Check `company_runs`, and that the published index grew.
2. The owner has said yes to the release and to the price effect above.

## Release

1. Point the `latest` tag at the candidate build (Actor settings > Builds, or the API's `taggedBuilds`).
2. Set the Store description and SEO description. Pushing a build does not change them:
   - Description: the `description` in `.actor/actor.json`
   - SEO description: "Search 1.6M+ jobs from 16,000+ company career sites on Greenhouse, Lever, Ashby,
     Workday and more, with salaries where stated. JSON, CSV or Excel. No coding."
   - The title stays the same.
3. Run the pre-filled example and one named-company search on `latest`.
4. Merge the branch to main and set `buildTag` back to `latest` in `.actor/actor.json`.

## Roll back

Point `latest` back at build 0.6.14 (`abF6uWuDXfe982RH3`) and restore the old description:
"Career site jobs from 5,300+ companies on Greenhouse, Lever, Ashby and Workday (Stripe, NVIDIA, CVS and
more), read from their public JSON APIs so it does not break. Salaries on nearly half of jobs, pay and
remote filters, only-new-jobs mode. $1.50 per 1,000 jobs."

## After releasing

- Watch failed runs and daily revenue for a week.
- Remove the iCIMS note from the listing when iCIMS is back.
