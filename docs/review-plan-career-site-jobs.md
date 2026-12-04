# Plan: first reviews and better search rank for Company Career Site Jobs

Drafted 3 Dec 2026. **A and B went live on 3 Dec** (build 0.6.12). The title became "Company Career Site Jobs API: Greenhouse, Lever, Ashby, Workday": "Career Site Jobs API" alone is our other listing's name, and Apify caps titles at 63 characters. C is not started.

## Where it stands

- 151 users, 16 of them new in the last 7 days. It's our only paying Actor: 7 paying users so far in December, $0.50.
- It has 0 reviews, even though every successful run already ends with a review request in the status message, the log and the SUMMARY record.
- Search ranks (3 Dec): "workday jobs" #7, "greenhouse" #23, "ashby" #24, "jobs api" #32, "career site" #60.

## What the top results tell us

I looked at the top 8 results for "greenhouse", "ashby", "career site" and "jobs api":

| Search | #1 result | Its users | Its reviews |
|---|---|---|---|
| greenhouse | memo23 Career Site ATS Jobs API | 337 | 6 (5.0 stars) |
| ashby | bovi Greenhouse, Lever & Ashby Job Scraper | 614 | 0 |
| career site | fantastic-jobs Career Site Job Listing API | 10,078 | 14 (4.1 stars) |
| jobs api | jobo.world ATS Jobs API | 1,175 | 3 (4.6 stars) |

Two lessons:

1. **Reviews help, but they aren't everything.** memo23 has half bovi's users yet beats it for "greenhouse", and its 6 five-star reviews are the likely difference. But bovi is #1 for "ashby" with no reviews at all.
2. **The exact words in the title matter a lot.** All of the top 8 results for "career site" have "Career Site" in the title. Ours never has: it's "Greenhouse, Lever, Ashby & Workday Jobs API — with Salaries". We ranked #32 on 21 Nov only because of the Actor's internal name (company-career-site-jobs). Since then, newer listings with "Career Site" in their titles have pushed us down to #60.

## Part 1: Reviews

**Why the current request isn't working:** it shows on every run, so people stop noticing it. Also, most of our 1,255 runs probably come from schedules, the API or MCP, where nobody reads the status message. We can't see who our users are or email them; Apify doesn't share that.

**Rule we keep:** no rewards for reviews (no free credits or discounts in exchange). Apify's terms forbid manipulating reviews, and a ban would cost more than it gains. We never write or arrange fake reviews either.

| Step | What changes | Effort | Needs a deploy? |
|---|---|---|---|
| 1a. Ask the right users at the right time | The Actor quietly counts each user's successful runs. Apify tells us an anonymous user ID per run. Only on a user's **3rd successful run**, and again on their 10th, does the status message lead with the review request. Other runs end with a plain "N jobs delivered." People who come back three times are the ones most likely to leave a good review. | ~1 hour | Yes |
| 1b. Make the request specific | Change the wording from "Found this useful?" to something concrete, for example: "You've pulled 3 batches of jobs with this Actor. If it saved you time, a 1-line review on the Store page is the single biggest help for a small developer: [link]". | 10 min | Yes (with 1a) |
| 1c. Reach API and MCP users | Add `reviewUrl` and a one-line `message` to the run's SUMMARY record, which API users fetch. This one is a low-probability win, but it costs nothing. | 10 min | Yes (with 1a) |
| 1d. Answer every Issue the same day | Apify's Issues tab is public, and a fast, friendly answer is the most natural moment to ask, "Glad that's fixed. If it's working well for you, a review would really help." We'd check it as part of the daily dashboard refresh. | Ongoing | No |
| 1e. Move the README request | Put it under the real-result example, where a reader has just seen that the Actor works, as well as at the top. | 5 min | Yes (README only) |

What to expect: if even 1 in 50 repeat users reviews, that's 2–3 reviews within a few weeks. Going from 0 reviews to 3 is the step that changes how a listing looks next to competitors.

## Part 2: Search rank

| Step | What changes | Risk |
|---|---|---|
| 2a. Put "Career Site" in the title | Change the title to **"Career Site Jobs API — Greenhouse, Lever, Ashby & Workday + Salaries"**, and the SEO title to match (under 60 characters: "Career Site Jobs API: Greenhouse, Lever, Ashby, Workday"). | Our "workday jobs" rank (#7) could slip a little. "Workday" stays in the title, so I expect it to hold. |
| 2b. Lead the description with the search words | First sentence: "Career site jobs from Greenhouse, Lever, Ashby and Workday…". | Low |
| 2c. Change one thing at a time | Make the title change, then wait 7 days and compare ranks before touching anything else. That way we know what worked. | None |

Keep as they are: the $1.50 price, the categories, and the logo.

## Order and timing

1. **This week:** 1a + 1b + 1c + 1e in one deploy (code and README), tested locally first. Then 2a (title), done on the same day so the 7-day comparison starts cleanly.
2. **From now on:** 1d, answering Issues the same day.
3. **10 Dec:** compare ranks and reviews with today's numbers. If "career site" moved up and "workday jobs" held, apply the same title approach to Career Site Jobs API (it's at #64 for "career site").
4. **15 Dec:** decide separately what to do with the 28 new Actors that have no users. This is outside this plan.

## What I need from you

A yes or no on each of these:
- **A.** The review changes (1a–1c, 1e): one code and README deploy.
- **B.** The new title and SEO title (2a, 2b).
- **C.** Answering Issues the same day (1d). This means I'd reply on Apify's public Issues tab, and each reply would still need your OK before I post it.
