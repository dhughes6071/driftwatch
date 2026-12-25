"""Release Company Career Site Jobs 0.7 -- only if the latest nightly crawl was good.

  python3 scripts/release_company_jobs_07.py             # check only, changes nothing
  python3 scripts/release_company_jobs_07.py --release   # check, release, test, roll back if a test fails
  Add --skip-crawl-checks to release before a good crawl (the owner chose this on 25 Dec 2026).

See docs/release-company-jobs-0.7.md. Never prints the token or the index URL.
"""
import datetime, json, re, sqlite3, sys, time, urllib.request

ROOT = "/Users/chaz-michaelmichaels/X402"  # the main checkout: .env and the crawl database live there
ACTOR = "acts/viridian_layout_ea2~company-career-site-jobs"
CANDIDATE, OLD_BUILD_ID, OLD_BUILD = "0.7.6", "abF6uWuDXfe982RH3", "0.6.14"
TOKEN = re.search(r"^APIFY_TOKEN=[\"']?([^\"'\n]+)", open(f"{ROOT}/.env").read(), re.M).group(1)
DESCRIPTION = ("Career site jobs from 16,000+ companies (Greenhouse, Lever, Ashby, Workday, Oracle and 13 more systems): 1.6M+ open jobs, "
               "refreshed daily, or named companies read live. Pay, remote and location filters, only-new-jobs mode. $1.50 per 1,000 jobs.")
SEO = ("Search 1.6M+ jobs from 16,000+ company career sites on Greenhouse, Lever, Ashby, Workday and more, "
       "with salaries where stated. JSON, CSV or Excel. No coding.")


def api(path, data=None, method=None):
    req = urllib.request.Request("https://api.apify.com/v2/" + path, data=json.dumps(data).encode() if data else None, method=method,
                                 headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=90))


def tags():
    return api(ACTOR)["data"]["taggedBuilds"]


def checks():
    db = sqlite3.connect(f"file:{ROOT}/data/career-index.db?mode=ro", uri=True, timeout=60)
    started, finished = db.execute("SELECT started_at, finished_at FROM runs ORDER BY started_at DESC LIMIT 1").fetchone()
    day = started[:10]
    ok = db.execute("SELECT COUNT(*) FROM company_runs WHERE ats = 'greenhouse' AND ok = 1 AND day = ?", (day,)).fetchone()[0]
    roles = db.execute("SELECT SUM(open) FROM company_runs WHERE ats = 'greenhouse' AND ok = 1 AND day = ?", (day,)).fetchone()[0] or 0
    man = json.load(urllib.request.urlopen(open(f"{ROOT}/data/career-manifest-url.txt").read().strip(), timeout=60))
    t = tags()
    fresh = started > "2026-12-26T00:00" and time.time() - datetime.datetime.fromisoformat(started.replace("Z", "+00:00")).timestamp() < 30 * 3600
    return [
        ("a crawl since the fix has finished", bool(fresh and finished), f"started {started}, finished {finished}"),
        ("Greenhouse boards loaded, at least 1,850", ok >= 1850, f"{ok} boards (941 on 25 Dec)"),
        ("Greenhouse jobs, at least 72,000", roles >= 72_000, f"{roles:,} jobs (63,132 on 25 Dec)"),
        ("that crawl was published", man["indexedAt"] == started, man["indexedAt"]),
        ("index at least 1.6M jobs and 16,000 companies", man["totalJobs"] >= 1_600_000 and man["companies"] >= 16_000,
         f"{man['totalJobs']:,} jobs, {man['companies']:,} companies"),
        (f"live is still {OLD_BUILD} and beta is {CANDIDATE}",
         t["latest"]["buildNumber"] == OLD_BUILD and t["beta"]["buildNumber"] == CANDIDATE,
         f"live {t['latest']['buildNumber']}, beta {t['beta']['buildNumber']}"),
    ]


def run(name, inp, build, good):
    r = api(f"{ACTOR}/runs?memory=2048&timeout=900" + (f"&build={build}" if build else ""), inp)["data"]
    while r["status"] in ("READY", "RUNNING"):
        time.sleep(5)
        r = api("actor-runs/" + r["id"])["data"]
    items = api(f"datasets/{r['defaultDatasetId']}/items?clean=true&fields=id,ats,companySlug")
    passed = r["status"] == "SUCCEEDED" and r["buildNumber"] == CANDIDATE and good(items)
    print(f"{'PASS' if passed else 'FAIL'}  {name}: {r['status']} on {r['buildNumber']}, {len(items)} jobs in {r['stats'].get('runTimeSecs')} s")
    return passed


def smoke(build=None):
    return all([
        run("broad search", {"titleKeywords": ["engineer"], "locationKeywords": ["United States"], "maxJobsPerCompany": 5, "maxJobs": 200},
            build, lambda x: len(x) == 200),
        run("named companies", {"companies": ["stripe", {"slug": "ramp", "ats": "ashby"}], "titleKeywords": ["engineer"], "maxJobs": 50},
            build, lambda x: len(x) == 50 and {i["companySlug"] for i in x} == {"stripe", "ramp"}),
    ])


def main():
    results = checks()
    if "--skip-crawl-checks" in sys.argv:
        print("Skipping the crawl checks: " + "; ".join(f"{n} ({d})" for n, _, d in results[:3]))
        results = results[3:]
    for name, passed, detail in results:
        print(f"{'PASS' if passed else 'FAIL'}  {name}: {detail}")
    if not all(p for _, p, _ in results):
        sys.exit("NOT RELEASED: a check failed. Nothing was changed.")
    if not smoke("beta"):
        sys.exit("NOT RELEASED: the beta failed a test run. Nothing was changed.")
    if "--release" not in sys.argv:
        print("All checks pass. Nothing was changed (no --release).")
        return
    before = api(ACTOR)["data"]
    old = {k: before.get(k) for k in ("description", "seoDescription")}
    json.dump(old, open(f"{ROOT}/data/company-jobs-listing-before-0.7.json", "w"), indent=1)

    def roll_back(why):
        api(ACTOR, {"taggedBuilds": {"latest": {"buildId": OLD_BUILD_ID}}, **old}, "PUT")
        sys.exit(f"ROLLED BACK: {why}. Live is {tags()['latest']['buildNumber']} again.")

    try:
        api(ACTOR, {"taggedBuilds": {"latest": {"buildId": tags()["beta"]["buildId"]}}, "description": DESCRIPTION, "seoDescription": SEO}, "PUT")
        a = api(ACTOR)["data"]
        good = a["taggedBuilds"]["latest"]["buildNumber"] == CANDIDATE and a["description"] == DESCRIPTION and a["pricingInfos"] == before["pricingInfos"]
        good = good and a["isPublic"] and a["title"] == before["title"] and smoke()
    except Exception as e:
        roll_back(f"{type(e).__name__}: {e}")
    if not good:
        roll_back("the live version did not pass its checks")
    print(f"RELEASED {CANDIDATE}.")


if __name__ == "__main__":
    main()
