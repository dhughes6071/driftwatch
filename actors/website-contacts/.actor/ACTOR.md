# Website Contact Scraper

Get **emails, phone numbers and social profiles from company websites**, one clean row per
website. It reads each site's homepage plus its **contact, about, team, imprint and legal pages**
and collects every email (including addresses hidden by Cloudflare or written as "name [at]
domain [dot] com"), every phone link, and links to Facebook, Instagram, LinkedIn, X, YouTube,
TikTok and more, plus the company name and address when the site publishes them. **Websites where
nothing is found are free.** No coding.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Sales and lead generation:** turn a list of company websites into emails and phone numbers.
- **Agencies:** enrich Google Maps or directory leads with contact details and social profiles.
- **Recruiters and partnerships:** find the right inbox (info@, sales@, partners@) for each company.
- **Data teams:** add social links and addresses to a company database.

**A real result** (`deardiary.coffee`; lists shortened):

```json
{
  "website": "https://deardiary.coffee/",
  "domain": "deardiary.coffee",
  "companyName": "Dear Diary Coffee",
  "emails": ["hello@deardiary.coffee"],
  "emailsOnDomain": ["hello@deardiary.coffee"],
  "phones": ["512-489-6757"],
  "socials": {
    "instagram": ["https://www.instagram.com/deardiary_coffee"],
    "facebook": ["https://www.facebook.com/deardiarycoffee"],
    "x": ["https://twitter.com/deardiary_atx"],
    "youtube": ["https://www.youtube.com/@deardiary_coffee"]
  },
  "address": "1212 Chicon Street #103, Austin, TX, 78702, United States",
  "contactPageUrl": "https://www.deardiary.coffee/contact-us",
  "pagesCrawled": ["https://www.deardiary.coffee/", "https://www.deardiary.coffee/contact-us", "https://www.deardiary.coffee/about-dear-diary-coffee", "…"]
}
```

## How to use it

1. Paste **websites or domains**, one per line (`example.com` or `https://www.example.com`).
   A Google Maps or CRM export's website column works as is.
2. Optionally set **maximum pages per website** (default 6) or **only websites with an email**.
3. Click **Start**. Each website is one row.

## Why this one

- **Pay per website, only when something is found.** Other contact scrapers charge for every page
  they open; here a website costs one event and a site with nothing found costs nothing.
- **Finds hidden emails:** Cloudflare-protected addresses, `[at]`/`[dot]` spellings, mailto
  links and schema.org data, with junk filtered out (image names, tracking addresses,
  placeholders like your@email.com).
- **Smart page choice:** contact pages first, then about, team, imprint and legal pages, in
  English, German, French, Spanish, Italian and Portuguese.
- **`emailsOnDomain`:** the addresses on the company's own domain, separated from Gmail or
  agency addresses.
- **Reliable:** sites that refuse datacenter IPs get one retry from a residential IP.
- **Fast:** about 200 websites in 4 to 5 minutes in our tests.

## Pricing

**$2.00 per 1,000 websites with contact details** on Apify's Free plan, with store discounts on
paid plans, plus Apify's standard run-start fee. Websites with nothing found or that can't be
reached are free. Proxy and compute costs are included. **Maximum websites with contacts** is a
hard cap, and Apify's maximum cost per run also works.

## Input

| Field | What it does |
|---|---|
| `websites` | Websites or domains. |
| `maxPagesPerSite` | Pages per website, homepage included (default 6, up to 30). |
| `onlyWithEmail` | Keep and charge only websites with an email. |
| `includeEmptyResults` | Free rows for websites with nothing found (default on). |
| `maxConcurrency` | Websites checked in parallel (default 25). |
| `maxResults` | Hard cap on charged rows: your cost control. |

## Output

| Field | Description |
|---|---|
| `website`, `finalUrl`, `domain` | The website you gave, where it ended up, and its domain |
| `companyName` | From the site's structured data, site name or title |
| `emails`, `emailsOnDomain` | All emails found; the ones on the company's own domain |
| `phones` | Phone numbers from phone links and structured data, one per number |
| `socials` | Profiles by network: facebook, instagram, linkedin, x, youtube, tiktok, pinterest, github, threads, whatsapp, telegram |
| `address` | From the site's structured data, when published |
| `contactPageUrl`, `pagesCrawled` | The contact page found, and every page read |
| `error` | On free rows: why nothing was found |

## Examples

**Enrich a list of companies**
```json
{ "websites": ["deardiary.coffee", "mozartscoffee.com", "spokesmancoffee.com"] }
```

**Only companies that publish an email, deeper crawl**
```json
{ "websites": ["example-one.com", "example-two.com"], "onlyWithEmail": true, "maxPagesPerSite": 12 }
```

Tip: run our **Google Maps Scraper** first, then paste its `website` column here.

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "website-contacts": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/website-contact-scraper"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http website-contacts "https://mcp.apify.com?tools=viridian_layout_ea2/website-contact-scraper"
```

Then ask, for example: *"Find the contact email and Instagram for each of these 20 bakery
websites."*

## Notes

- It reads public pages of the websites you give it; it doesn't guess or verify emails.
- Some sites hide contacts behind forms or scripts; those come back as free rows.
- Sites that show a bot challenge are reported and skipped, never worked around.
- Contact details are business information. Use them in line with the marketing and privacy laws
  that apply to you (for example CAN-SPAM, GDPR).
