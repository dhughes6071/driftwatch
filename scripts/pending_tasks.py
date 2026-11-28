"""Public preset tasks for the Actors waiting on Apify's daily publish limit (27 Nov 2026).

Run once per Actor after it is published:  python3 scripts/pending_tasks.py <actorId>
Reads APIFY_TOKEN from the environment. Creates each task and makes it public.
"""
import json, os, sys, urllib.request, urllib.error

TASKS = {
    "7ROtswPIciOsBUXH1": [  # Google News Scraper
        ("google-news-company-mentions", "Every news article about a company", "Google News Company Mentions Scraper", "Every Google News article about a company over a date range, with real article URLs.", {"queries": ["\"Nvidia\""], "timeframe": "30d", "maxArticlesPerQuery": 500}, ["queries", "timeframe", "maxArticlesPerQuery"]),
        ("google-news-alerts", "Google News alert: only new articles", "Google News Alerts — New Articles Only", "Only the Google News articles published since the last run, for scheduled news alerts.", {"queries": ["artificial intelligence"], "timeframe": "1d", "onlyNewArticles": True}, ["queries", "edition", "onlyNewArticles"]),
        ("google-news-top-stories", "Google News top stories by country", "Google News Top Stories Scraper", "Today's Google News top stories for any country and language edition.", {"topics": ["TOP"], "edition": "US:en"}, ["topics", "edition"]),
        ("google-news-business-tech", "Business and technology headlines", "Google News Business & Technology Headlines", "Google News business and technology headlines for any edition, with publishers and times.", {"topics": ["BUSINESS", "TECHNOLOGY"], "edition": "GB:en"}, ["topics", "edition"]),
        ("google-news-site-search", "News from specific publishers", "Google News by Publisher Scraper", "Google News articles from chosen publishers (site: search), with real URLs and dates.", {"queries": ["climate site:bbc.com OR site:reuters.com"], "timeframe": "7d"}, ["queries", "timeframe"]),
        ("google-news-germany", "German news by keyword", "Google News Germany Scraper", "Google News Germany (DE:de) search results and topics, with real article URLs.", {"queries": ["Bundesliga"], "edition": "DE:de", "timeframe": "7d"}, ["queries", "edition", "timeframe"]),
    ],
    "TYL5GucMPD5gQDLwA": [  # Google Maps Scraper
        ("google-maps-leads-no-website", "Local businesses without a website", "Google Maps Leads Without a Website", "Local businesses on Google Maps that list no website: web-design and marketing leads with phones.", {"searchTerms": ["restaurant"], "locations": ["Leeds, UK"], "country": "gb", "websiteFilter": "without", "onlyWithPhone": True, "maxPlacesPerSearch": 200}, ["searchTerms", "locations", "websiteFilter"]),
        ("google-maps-dentists", "Dentists in any city", "Google Maps Dentists Scraper", "Dentists from Google Maps for any city, with phones, websites, ratings and hours.", {"searchTerms": ["dentists"], "locations": ["Austin, TX"], "maxPlacesPerSearch": 200}, ["searchTerms", "locations", "maxPlacesPerSearch"]),
        ("google-maps-restaurants", "Restaurants in a city", "Google Maps Restaurants Scraper", "Restaurants from Google Maps with ratings, review counts, price level, hours and phones.", {"searchTerms": ["restaurants"], "locations": ["Chicago, IL"], "maxPlacesPerSearch": 300, "minRating": 4}, ["searchTerms", "locations", "minRating"]),
        ("google-maps-contractors", "Contractors and trades leads", "Google Maps Contractors Leads Scraper", "Plumbers, electricians and roofers from Google Maps with phones and websites for lead lists.", {"searchTerms": ["plumbers", "electricians", "roofers"], "locations": ["Denver, CO"], "maxPlacesPerSearch": 200}, ["searchTerms", "locations", "maxPlacesPerSearch"]),
        ("google-maps-zip-code", "Every business of a type in a ZIP code", "Google Maps Businesses by ZIP Code", "All businesses of one type in a ZIP code from Google Maps, using a grid search.", {"searchTerms": ["coffee"], "locations": ["78704"], "maxPlacesPerSearch": 300, "searchRadiusKm": 6}, ["searchTerms", "locations", "searchRadiusKm"]),
        ("google-maps-low-reviews", "Businesses with few reviews", "Google Maps Low-Review Businesses Scraper", "Local businesses with few Google reviews, for reputation and marketing outreach.", {"searchTerms": ["hair salon"], "locations": ["Miami, FL"], "maxPlacesPerSearch": 300, "onlyWithPhone": True}, ["searchTerms", "locations", "minReviews"]),
    ],
    "okzqhWY9H5jc3PE2K": [  # App Store Scraper (apps)
        ("app-store-top-grossing-games", "Top grossing iPhone games", "App Store Top Grossing Games Scraper", "Apple's top grossing iPhone games for any country, with ratings, prices and details.", {"charts": ["top-grossing"], "categories": ["games"], "countries": ["us"]}, ["charts", "categories", "countries"]),
        ("app-store-top-free", "Top free iPhone apps", "App Store Top Free Apps Scraper", "Apple's top free iPhone apps by country and category, with full app details.", {"charts": ["top-free"], "categories": ["all"], "countries": ["us", "gb"]}, ["charts", "categories", "countries"]),
        ("app-store-keyword-search", "Apps ranking for a keyword", "App Store Keyword Search Scraper", "Which App Store apps rank for a keyword, with ratings, rating counts and prices.", {"searchTerms": ["habit tracker"], "maxResultsPerQuery": 200}, ["searchTerms", "countries", "minRatingCount"]),
        ("app-store-developer-apps", "Every app from a developer", "App Store Developer Apps Scraper", "All App Store apps from any developer, with ratings, versions and update dates.", {"apps": ["https://apps.apple.com/us/developer/google-llc/id281956209"]}, ["apps", "countries"]),
        ("app-store-finance-charts", "Top finance apps by country", "App Store Finance Apps Charts Scraper", "Apple's top free and grossing Finance apps across several countries.", {"charts": ["top-free", "top-grossing"], "categories": ["finance"], "countries": ["us", "gb", "de"]}, ["charts", "categories", "countries"]),
        ("app-store-app-details", "Details for a list of apps", "App Store App Details Scraper", "Full App Store details for a list of apps: price, ratings, version, size, languages.", {"apps": ["324684580", "570060128", "389801252"]}, ["apps", "countries"]),
    ],
    "vdhmgFwSd2C2D47pc": [  # YouTube Channel Scraper
        ("youtube-influencers-with-email", "YouTube creators with a public email", "YouTube Influencer Email Finder", "YouTube creators in a niche with 10K-200K subscribers and a public contact email in their description.", {"searchQueries": ["home workout"], "maxChannelsPerSearch": 200, "minSubscribers": 10000, "maxSubscribers": 200000, "onlyWithEmail": True}, ["searchQueries", "minSubscribers", "maxSubscribers"]),
        ("youtube-channel-details", "Details for a list of channels", "YouTube Channel Details Scraper", "Subscribers, total views, video count, country, join date and links for any YouTube channels.", {"channels": ["@mkbhd", "@veritasium", "@3blue1brown"]}, ["channels"]),
        ("youtube-channel-search", "Find YouTube channels by keyword", "YouTube Channel Search Scraper", "YouTube channels for any keyword with subscribers, views, country and links.", {"searchQueries": ["home cooking"], "maxChannelsPerSearch": 100}, ["searchQueries", "maxChannelsPerSearch"]),
        ("youtube-micro-influencers", "Micro-influencers on YouTube", "YouTube Micro-Influencer Finder", "Smaller YouTube creators (1K-50K subscribers) in a niche, with links and recent video views.", {"searchQueries": ["skincare routine"], "maxChannelsPerSearch": 200, "minSubscribers": 1000, "maxSubscribers": 50000, "includeRecentVideos": True}, ["searchQueries", "minSubscribers", "maxSubscribers"]),
        ("youtube-channel-performance", "Channel stats with recent video views", "YouTube Channel Performance Checker", "YouTube channel stats plus their latest video and average views of the last 10 videos.", {"channels": ["@mkbhd", "@veritasium"], "includeRecentVideos": True}, ["channels", "includeRecentVideos"]),
        ("youtube-channel-emails", "Public emails of YouTube channels", "YouTube Channel Email Scraper", "Contact emails YouTube channels publish in their description, plus their links and size.", {"searchQueries": ["real estate agent"], "maxChannelsPerSearch": 200, "onlyWithEmail": True}, ["searchQueries", "channels", "onlyWithEmail"]),
    ],
    "dvBEtdCvmquBZ6Gwm": [  # Pinterest Scraper
        ("pinterest-search-pins", "Pinterest pins for any search", "Pinterest Search Pins Scraper", "Pinterest pins for any search with titles, descriptions, outbound links, images and dates.", {"searchQueries": ["living room ideas"], "maxPinsPerSource": 200}, ["searchQueries", "maxPinsPerSource"]),
        ("pinterest-product-pins", "Products people pin (pins with a shop link)", "Pinterest Product Research Scraper", "Pinterest pins that link to shops like Amazon and Etsy, for product and trend research.", {"searchQueries": ["boho bedroom decor"], "maxPinsPerSource": 500, "onlyWithLink": True}, ["searchQueries", "onlyWithLink"]),
        ("pinterest-board-pins", "Every pin on a Pinterest board", "Pinterest Board Scraper", "All pins on any public Pinterest board with links, images and dates.", {"urls": ["https://www.pinterest.com/marthastewart/letscelebrate-pin-party/"], "maxPinsPerSource": 1000}, ["urls", "maxPinsPerSource"]),
        ("pinterest-profile-stats", "Pinterest profile followers and monthly views", "Pinterest Profile Scraper", "Followers, monthly views, pins, boards and website for any Pinterest profiles.", {"urls": ["marthastewart", "https://www.pinterest.com/bhg/"]}, ["urls"]),
        ("pinterest-profile-pins", "A creator's latest Pinterest pins", "Pinterest User Pins Scraper", "A Pinterest profile's stats plus the pins it created, with links and images.", {"urls": ["marthastewart"], "includeProfilePins": True, "maxPinsPerSource": 200}, ["urls", "includeProfilePins", "maxPinsPerSource"]),
        ("pinterest-recipe-pins", "Recipe pins and the sites they link to", "Pinterest Recipe Pins Scraper", "Recipe pins from Pinterest search with the food blogs and sites they link to.", {"searchQueries": ["easy dinner recipes"], "maxPinsPerSource": 300, "onlyWithLink": True}, ["searchQueries", "maxPinsPerSource"]),
    ],
    "9TFWy4xGKScL4hI5i": [  # Telegram Channel Scraper
        ("telegram-channel-posts", "Latest posts from Telegram channels", "Telegram Channel Posts Scraper", "Latest posts from public Telegram channels with text, views, reactions, links and media.", {"channels": ["https://t.me/durov", "@telegram"], "maxPostsPerChannel": 100}, ["channels", "maxPostsPerChannel"]),
        ("telegram-channel-archive", "A Telegram channel's posts since a date", "Telegram Channel Archive Scraper", "Every post a public Telegram channel published since a date, with views and links.", {"channels": ["@bbcrussian"], "postsAfter": "2026-11-01", "maxPostsPerChannel": 5000}, ["channels", "postsAfter", "maxPostsPerChannel"]),
        ("telegram-channel-subscribers", "Subscriber counts for Telegram channels", "Telegram Channel Subscribers Checker", "Subscribers, description and media counts for any public Telegram channels.", {"channels": ["durov", "telegram", "bbcrussian"], "onlyChannelInfo": True}, ["channels"]),
        ("telegram-keyword-search", "Telegram posts mentioning a keyword", "Telegram Channel Keyword Search", "Posts in public Telegram channels that mention your keyword, using Telegram's channel search.", {"channels": ["@telegram"], "searchInChannel": "stars", "maxPostsPerChannel": 200}, ["channels", "searchInChannel"]),
        ("telegram-news-channels", "News from Telegram channels", "Telegram News Channels Scraper", "Recent posts from Telegram news channels with exact times, views and links.", {"channels": ["@bbcrussian"], "maxPostsPerChannel": 300, "includeChannelInfo": True}, ["channels", "maxPostsPerChannel", "includeChannelInfo"]),
        ("telegram-posts-for-ai", "Telegram posts for AI and analysis", "Telegram Posts for AI and Sentiment Analysis", "Clean, dated text from public Telegram channels for LLMs, research and sentiment analysis.", {"channels": ["https://t.me/durov"], "maxPostsPerChannel": 1000}, ["channels", "maxPostsPerChannel", "postsAfter"]),
    ],
    "MHUXqem48CHRVOrKw": [  # Website Contact Scraper
        ("website-emails-finder", "Find emails on company websites", "Website Email Finder", "Emails, phones and social profiles from a list of company websites, one row per site.", {"websites": ["deardiary.coffee", "mozartscoffee.com", "spokesmancoffee.com"]}, ["websites", "maxPagesPerSite"]),
        ("website-emails-only", "Only companies with a public email", "Company Email Scraper (Emails Only)", "Company websites that publish an email address, with phones and social links. Sites without an email are free.", {"websites": ["deardiary.coffee", "mozartscoffee.com"], "onlyWithEmail": True}, ["websites", "onlyWithEmail"]),
        ("website-social-profiles", "Social profiles of companies", "Company Social Media Profile Finder", "Facebook, Instagram, LinkedIn, X, YouTube and TikTok profiles found on company websites.", {"websites": ["deardiary.coffee", "fleetcoffee.com"]}, ["websites"]),
        ("website-phone-numbers", "Phone numbers from company websites", "Company Phone Number Scraper", "Phone numbers from company websites' contact pages and structured data, one row per site.", {"websites": ["riverparkdentalatx.com", "kickbuttcoffee.com"]}, ["websites"]),
        ("website-deep-contact-crawl", "Deeper crawl for hard-to-find emails", "Website Contact Deep Crawl", "Reads up to 15 contact, about, team and legal pages per website to find hidden emails and phones.", {"websites": ["stouthauscoffee.com"], "maxPagesPerSite": 15}, ["websites", "maxPagesPerSite"]),
        ("website-leads-enrichment", "Enrich a lead list with contacts", "Lead List Contact Enrichment", "Add emails, phones and social profiles to a list of lead websites, for example from Google Maps.", {"websites": ["spokesmancoffee.com", "epochcoffee.com", "deardiary.coffee"], "maxPagesPerSite": 8}, ["websites", "onlyWithEmail"]),
    ],
    "6UU5AHRfnBuSdD7XM": [  # Airbnb Scraper
        ("airbnb-city-prices", "Airbnb prices in a city for your dates", "Airbnb Prices by City", "Every Airbnb listing in a city with the total and nightly price for your dates and guests, rating and rooms.", {"locations": ["Nashville, TN"], "checkIn": "2027-03-12", "checkOut": "2027-03-14", "adults": 2, "maxListingsPerSearch": 300}, ["locations", "checkIn", "checkOut", "adults", "maxListingsPerSearch"]),
        ("airbnb-listing-details", "Airbnb listings with amenities and host", "Airbnb Listing Details Scraper", "Airbnb listings with description, amenities, house rules, sub-ratings, review highlights and host details.", {"locations": ["Austin, TX"], "includeDetails": True, "maxListingsPerSearch": 50}, ["locations", "includeDetails", "maxListingsPerSearch"]),
        ("airbnb-large-homes", "Large entire homes on Airbnb", "Airbnb Large Homes Finder", "Entire homes with 4+ bedrooms in a destination, with prices, ratings and coordinates.", {"locations": ["Lake Tahoe"], "roomType": "entire", "minBedrooms": 4, "maxListingsPerSearch": 200}, ["locations", "roomType", "minBedrooms"]),
        ("airbnb-market-research", "Short-term rental market data", "Airbnb Market Research (STR Data)", "Up to 1,000 listings per city for short-term rental investors: prices, ratings, reviews, bedrooms and locations.", {"locations": ["Miami, FL"], "checkIn": "2027-01-15", "checkOut": "2027-01-18", "maxListingsPerSearch": 1000}, ["locations", "checkIn", "checkOut", "maxListingsPerSearch"]),
        ("airbnb-europe-eur", "Airbnb listings in Europe in euros", "Airbnb Europe Scraper (EUR)", "Airbnb listings in a European city with prices in euros, ratings, rooms and photos.", {"locations": ["Lisbon, Portugal"], "currency": "EUR", "adults": 2, "maxListingsPerSearch": 200}, ["locations", "currency", "adults"]),
        ("airbnb-budget-stays", "Cheap Airbnb stays under a price", "Airbnb Budget Stays Finder", "Airbnb listings under a nightly price with the best ratings, for your dates.", {"locations": ["New York, NY"], "checkIn": "2026-12-18", "checkOut": "2026-12-21", "priceMax": 120, "maxListingsPerSearch": 200}, ["locations", "checkIn", "checkOut", "priceMax"]),
    ],
    "r1FIm8vP5lUdf18so": [  # Website Content Crawler to Markdown
        ("docs-to-markdown-rag", "Documentation site to Markdown for RAG", "Docs to Markdown for RAG", "Crawl a documentation site and get every page as clean Markdown for a vector database or custom GPT.", {"startUrls": ["https://docs.python.org/3/tutorial/"], "maxCrawlPages": 200}, ["startUrls", "maxCrawlPages"]),
        ("help-center-knowledge-base", "Help center to an AI knowledge base", "Help Center to AI Knowledge Base", "Turn a help center or FAQ into clean Markdown articles for an AI support assistant.", {"startUrls": ["https://docs.apify.com/platform"], "maxCrawlPages": 300}, ["startUrls", "maxCrawlPages"]),
        ("blog-sitemap-markdown", "Every blog post via the sitemap", "Blog to Markdown (Sitemap Crawl)", "All posts of a blog from its sitemap, as Markdown and text with title, date-ready metadata and canonical URL.", {"startUrls": ["https://blog.cloudflare.com/"], "useSitemaps": True, "excludeUrlGlobs": ["https://blog.cloudflare.com/tag/**"], "maxCrawlPages": 500}, ["startUrls", "useSitemaps", "excludeUrlGlobs", "maxCrawlPages"]),
        ("single-pages-to-markdown", "Convert a list of web pages to Markdown", "Web Page to Markdown Converter", "Just the pages you list, converted to clean Markdown and text, no crawling.", {"startUrls": ["https://en.wikipedia.org/wiki/Web_scraping", "https://react.dev/learn"], "maxCrawlDepth": 0}, ["startUrls"]),
        ("whole-website-text", "Whole website text export", "Whole Website Text Extractor", "Crawl an entire website and export the text of every page, for analysis or AI training.", {"startUrls": ["https://www.python.org/"], "stayWithinStartPath": False, "maxCrawlPages": 500}, ["startUrls", "maxCrawlPages"]),
        ("seo-content-audit", "Titles, descriptions and content for SEO", "Website SEO Content Audit", "Every page's title, meta description, canonical URL, language and text for an SEO content audit.", {"startUrls": ["https://www.postgresql.org/about/"], "saveMarkdown": False, "maxCrawlPages": 300}, ["startUrls", "maxCrawlPages"]),
    ],
}

def main(aid: str) -> None:
    token = os.environ["APIFY_TOKEN"]
    h = {"Authorization": "Bearer " + token, "content-type": "application/json"}
    def api(path, data, method="POST"):
        req = urllib.request.Request("https://api.apify.com/v2" + path, data=json.dumps(data).encode(), method=method, headers=h)
        return json.load(urllib.request.urlopen(req))["data"]
    for name, title, seo, desc, inp, fields in TASKS[aid]:
        try:
            t = api("/actor-tasks", {"actId": aid, "name": name, "title": title, "description": desc, "input": inp, "options": {"memoryMbytes": 512, "timeoutSecs": 900}})
            u = api(f"/actor-tasks/{t['id']}", {"isPublic": True, "publicConfig": {"seoTitle": seo, "seoDescription": desc, "inputSchemaFields": fields, "datasetView": "overview"}}, "PUT")
            print(name, "public" if u.get("isPublic") else "private")
        except urllib.error.HTTPError as e:
            print(name, "ERR", e.read()[:200])

if __name__ == "__main__":
    main(sys.argv[1])
