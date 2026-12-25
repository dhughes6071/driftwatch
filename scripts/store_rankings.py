"""Where each CMM Research Actor ranks in Apify Store search, for the queries buyers use.

  python3 scripts/store_rankings.py            # prints and appends to research/data/store_rankings.csv
"""
import csv, datetime, http.client, json, os, sys, time, urllib.error, urllib.parse, urllib.request

USER = "viridian_layout_ea2"
QUERIES = ["jobs", "job scraper", "jobs api", "job listings", "greenhouse", "lever jobs", "ashby", "ashby jobs", "workday",
           "workday jobs", "salary", "career site", "hiring", "companies hiring", "hiring signals", "sales leads",
           "funding", "form d", "startups funding", "nurse jobs", "hospital jobs", "healthcare jobs", "shopify",
           "shopify stores", "shopify leads", "ecommerce leads",
           "google ads", "google ads transparency", "ads transparency", "ad library",
           "google trends", "trends", "trending searches",
           "google flights", "flights", "flight prices",
           "youtube transcript", "youtube", "transcript", "subtitles",
           "google play reviews", "google play", "app store reviews", "app store", "app reviews",
           "youtube comments", "comments", "youtube scraper", "youtube channel", "youtube videos",
           "google news", "news", "news api",
           "google maps", "google maps scraper", "maps", "leads", "local business",
           "app store scraper", "ios apps", "app charts",
           "youtube channel scraper", "youtube email", "influencer",
           "pinterest", "pinterest scraper", "pins",
           "telegram", "telegram channel", "telegram scraper",
           "contact details", "email extractor", "website emails", "email scraper",
           "airbnb", "airbnb scraper", "airbnb listings",
           "website content crawler", "website to markdown", "rag crawler",
           "seek", "seek jobs", "seek scraper",
           "screenshot", "website screenshot", "screenshot url",
           "amazon", "amazon product scraper", "amazon search", "amazon best sellers",
           "zillow", "zillow scraper", "real estate", "zillow rentals",
           "wellfound", "angellist", "startup jobs",
           "vinted", "vinted scraper",
           "yahoo finance", "stock price", "stock data",
           "substack", "substack scraper", "newsletter",
           "dice", "dice jobs", "tech jobs", "kleinanzeigen", "ebay kleinanzeigen", "truth social", "truth social scraper"]
OUT = os.path.join(os.path.dirname(__file__), "..", "research", "data", "store_rankings.csv")

WAITS = [2, 5, 15, 30]  # seconds before each retry


def search(q):
    """One Store search. Network errors, 429s, 5xx and broken replies are retried; other HTTP errors are not."""
    url = "https://api.apify.com/v2/store?" + urllib.parse.urlencode({"search": q, "limit": 100})
    for wait in WAITS + [None]:
        try:
            with urllib.request.urlopen(url, timeout=30) as res:
                return json.load(res)
        except (OSError, http.client.HTTPException, ValueError) as e:
            permanent = isinstance(e, urllib.error.HTTPError) and e.code != 429 and e.code < 500
            if permanent or wait is None:
                raise RuntimeError(f"Store search {q!r} failed: {e!r}") from e
            print(f"Store search {q!r}: {e!r}, retrying in {wait}s", file=sys.stderr)
            time.sleep(wait)


today = datetime.date.today().isoformat()
rows = []
for q in QUERIES:
    r = search(q)
    items = r["data"]["items"]
    hits = [(i + 1, a["name"]) for i, a in enumerate(items) if a["username"] == USER]
    for rank, name in hits or [(None, None)]:
        rows.append({"date": today, "query": q, "results": r["data"]["total"], "rank": rank or "", "actor": name or ""})
    print(f"{q:20} {r['data']['total']:6} results   " + (", ".join(f"#{k} {n}" for k, n in hits) or "not in top 100"))

# One set of rows per day: a second run the same day replaces the first.
old = [r for r in csv.DictReader(open(OUT))] if os.path.exists(OUT) else []
with open(OUT, "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=["date", "query", "results", "rank", "actor"])
    w.writeheader()
    w.writerows([r for r in old if r["date"] != today] + rows)
