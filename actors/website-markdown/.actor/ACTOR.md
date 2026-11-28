# Website Content Crawler to Markdown

Crawl any website and get **every page as clean Markdown and plain text**, ready for **LLMs, RAG
pipelines, vector databases, custom GPTs and AI agents**. Navigation, footers, cookie banners and
scripts are removed; headings, lists, **tables**, code blocks, links and images are kept. Each page
comes with its title, description, language, canonical URL and Open Graph tags. Follows links
within the site, can add every page from the **sitemap**, takes include and exclude URL patterns,
and respects **robots.txt**. A fast HTTP crawler with **one flat price: $1 per 1,000 pages**.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **AI and RAG builders:** feed documentation, help centers and blogs into a vector database or a
  custom GPT.
- **Support teams:** turn a help center into a knowledge base for an AI assistant.
- **Researchers and analysts:** collect the text of whole websites in one clean format.
- **SEO and content teams:** audit titles, descriptions, canonical URLs and page content at scale.

**A real result** (from a crawl of `https://react.dev/learn`; Markdown shortened):

```json
{
  "url": "https://react.dev/learn/add-react-to-an-existing-project",
  "crawl": { "depth": 1, "httpStatusCode": 200, "referrerUrl": "https://react.dev/learn" },
  "metadata": {
    "title": "Add React to an Existing Project – React",
    "languageCode": "en",
    "canonicalUrl": "https://react.dev/learn/add-react-to-an-existing-project"
  },
  "markdown": "# Add React to an Existing Project – React\n\nIf you want to add some interactivity to your existing project, you don’t have to rewrite it in React. …\n\n## Using React for an entire subroute of your existing website\n\n…",
  "text": "If you want to add some interactivity to your existing project, …"
}
```

## How to use it

1. Add one or more **Start URLs**, for example `https://docs.example.com` or a section like
   `https://example.com/blog`.
2. Set **Maximum pages** (your cost control). Several sites share it in turns.
3. Optionally turn on **Use sitemaps**, add **Only URLs matching** / **Skip URLs matching** patterns
   like `https://example.com/blog/**`, or turn off **Stay under the start URL's path** to crawl the
   whole site.
4. Click **Start**, then export as JSON, CSV or Excel, or read the dataset from the API.

## Why this one

- **One predictable price:** $1 per 1,000 pages, proxy and compute included. No compute-unit
  guessing.
- **Clean Markdown for AI:** main content found with Mozilla Readability (the engine behind
  Firefox Reader View), boilerplate removed, tables kept as Markdown tables.
- **Fast:** 1,000 documentation pages from three sites in about 3.5 minutes in our tests.
- **Polite by default:** respects robots.txt and stays inside the part of the site you asked for.
- **Fair across sites:** several start URLs share the page cap in turns, so one huge site doesn't
  use it all.

## Pricing

| Event | Price |
|---|---|
| Page saved | **$1.00 per 1,000 pages** |

Pages that fail or have no text are free. Plus Apify's standard run-start fee. Paid Apify plans get
store discounts. **Maximum pages** is a hard cap, and Apify's maximum cost per run also works: if
your limit is reached mid-run, the crawler stops cleanly and keeps everything saved so far.

## Input

| Field | What it does |
|---|---|
| `startUrls` | Websites or sections to crawl. |
| `maxCrawlPages` | Pages to save in total (default 100). |
| `maxCrawlDepth` | Links away from a start URL (default 20; 0 = only the start URLs). |
| `stayWithinStartPath` | Only pages under the start URL's path (default on). |
| `includeUrlGlobs`, `excludeUrlGlobs` | URL patterns to keep or skip (`**` = anything, `*` = anything except `/`). |
| `useSitemaps` | Also add pages listed in the site's sitemap. |
| `respectRobotsTxt` | Skip pages robots.txt disallows (default on). |
| `htmlTransformer` | `readability` (default), `main` (whole main area) or `none`. |
| `removeElementsCssSelector` | CSS selectors removed before conversion. |
| `saveMarkdown`, `saveText`, `saveHtml` | What to save for each page. |
| `maxConcurrency` | Parallel requests (default 20). |

## Output

| Field | Description |
|---|---|
| `url` | The page (after redirects) |
| `crawl` | `loadedUrl`, `requestedUrl`, `loadedAt`, `referrerUrl`, `depth`, `httpStatusCode` |
| `metadata` | `title`, `description`, `author`, `languageCode`, `canonicalUrl`, `openGraph` |
| `markdown` | The page's main content as Markdown |
| `text` | The same as plain text |
| `html` | The cleaned main-content HTML (if turned on) |

The run's **SUMMARY** record lists pages saved, failed, empty and skipped by robots.txt.

## Examples

**A documentation site for RAG**
```json
{ "startUrls": ["https://docs.python.org/3/tutorial/"], "maxCrawlPages": 500 }
```

**Only blog posts, using the sitemap**
```json
{ "startUrls": ["https://blog.cloudflare.com/"], "useSitemaps": true, "excludeUrlGlobs": ["https://blog.cloudflare.com/tag/**"], "maxCrawlPages": 2000 }
```

**Just these pages, no crawling**
```json
{ "startUrls": ["https://example.com/pricing", "https://example.com/about"], "maxCrawlDepth": 0 }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "website-markdown": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/website-content-crawler-markdown"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http website-markdown "https://mcp.apify.com?tools=viridian_layout_ea2/website-content-crawler-markdown"
```

Then ask, for example: *"Crawl the docs at https://docs.example.com and summarize how
authentication works."*

## Notes

- It reads pages as the server sends them (no browser), which covers documentation sites, blogs,
  help centers, news and most company websites. Pages that only show content after JavaScript
  runs may come back short.
- Sites that refuse datacenter IPs with a plain 403 are read from residential IPs automatically.
  Bot challenges (CAPTCHAs) are never bypassed; those pages are reported as failed and are free.
- Only crawl content you have the right to use.
