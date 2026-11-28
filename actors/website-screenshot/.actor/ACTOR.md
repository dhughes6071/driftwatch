# Website Screenshot Generator

Take **screenshots of any web page** with a real Chrome browser: the **full page** or just the
visible area, **desktop or mobile (iPhone)**, as **PNG, JPEG or PDF**, or **just one element** (a
chart, a pricing table, a tweet). **Cookie banners and chat bubbles are hidden** automatically,
**lazy-loaded images** can be loaded by scrolling first, and **dark mode** is one switch. Each image
is saved to the run's storage with a direct link in the results. Pages that fail or are blocked are
free.

*Built and maintained by CMM Research.* Need a custom feed? Email us at
[chazmichael_michaels@icloud.com](mailto:chazmichael_michaels@icloud.com).

**Found it useful?** A short review on this page takes 30 seconds and helps other people find it. Something missing or broken? Email us first and we'll fix it.

**Who uses it**

- **Marketers and agencies:** capture competitor homepages, landing pages and ads over time.
- **SEO and web teams:** visual checks of many pages after a release, on desktop and mobile.
- **Compliance and archiving:** keep a dated visual record of pages, as images or PDFs.
- **AI agents:** give a vision model a picture of a page.

**A real result** (from `python.org`; the link is shortened):

```json
{
  "url": "https://python.org/",
  "finalUrl": "https://www.python.org/",
  "title": "Welcome to Python.org",
  "statusCode": 200,
  "screenshotUrl": "https://api.apify.com/v2/key-value-stores/…/records/python-org-dded2565.png?signature=…",
  "key": "python-org-dded2565.png",
  "format": "png",
  "bytes": 427774,
  "device": "desktop",
  "viewport": { "width": 1280, "height": 800 },
  "fullPage": true,
  "capturedAt": "2026-11-28T03:53:51.103Z"
}
```

## How to use it

1. Add your **URLs**, one per line.
2. Pick **PNG, JPEG or PDF**, **full page** or visible area, and **desktop or mobile**.
3. Optional: **scroll to load lazy images**, an **extra delay**, **only this element** (a CSS
   selector), extra elements to hide, **dark mode**.
4. Click **Start**. Open the results table to see every screenshot, or download them from the
   run's key-value store.

## Why this one

- **Mobile and desktop:** a real iPhone-sized viewport at 3× sharpness, or any desktop width up to
  4K with retina density.
- **Clean shots:** common cookie banners (OneTrust, Cookiebot, Didomi, Usercentrics and others)
  and chat widgets are hidden with CSS. Nothing is clicked or accepted for you.
- **Element screenshots and PDFs**, not just images of the whole page.
- **Fast pages:** analytics and ad trackers are skipped, so pages settle sooner.
- **Fair billing:** pages that time out or show a bot check are free.

## Pricing

| Event | Price |
|---|---|
| Screenshot | **$3.00 per 1,000 screenshots** |

Pages that fail or are blocked are free. Plus Apify's standard run-start fee. Paid Apify plans get
store discounts. Compute and proxy costs are included. Apify's maximum cost per run also works: if
your limit is reached mid-run, the Actor stops cleanly and keeps everything captured so far.

## Input

| Field | What it does |
|---|---|
| `urls` | Pages to capture. |
| `format` | `png` (default), `jpeg` or `pdf`. |
| `jpegQuality` | 1–100 for JPEG (default 80). |
| `fullPage` | Whole page (default) or just the visible area. |
| `maxHeight` | Cut very long pages at this height (default 10,000 px). |
| `device` | `desktop` (default) or `mobile`. |
| `viewportWidth`, `viewportHeight`, `scale` | Desktop size and pixel density. |
| `waitUntil` | `load` (default), `networkidle` or `domcontentloaded`. |
| `delay` | Extra wait in milliseconds. |
| `scrollToBottom` | Scroll first so lazy images load. |
| `selector` | Capture only this element. |
| `hideCookieBanners`, `selectorsToHide` | Elements to hide. |
| `darkMode` | Ask for the site's dark theme. |
| `timeoutSecs`, `maxConcurrency` | Page timeout and parallel pages. |

## Output

| Field | Description |
|---|---|
| `url`, `finalUrl`, `title`, `statusCode` | The page |
| `screenshotUrl`, `key` | Link to the file and its key in the run's key-value store |
| `format`, `bytes` | File type and size |
| `device`, `viewport`, `fullPage`, `selector` | How it was captured |
| `error` | Why a page failed or was blocked (those rows are free) |
| `capturedAt` | When |

## Examples

**Mobile screenshots of landing pages**
```json
{ "urls": ["https://stripe.com", "https://vercel.com"], "device": "mobile", "fullPage": false }
```

**Full-page PDFs for an archive**
```json
{ "urls": ["https://en.wikipedia.org/wiki/Web_scraping"], "format": "pdf" }
```

**Just the pricing table, in dark mode**
```json
{ "urls": ["https://example.com/pricing"], "selector": "#pricing", "darkMode": true }
```

## Use it from Claude, Cursor or any AI agent (MCP)

Apify's hosted MCP server lets an AI assistant run this Actor as a tool. Add this to your
client's MCP settings (Claude Desktop, Cursor, VS Code, Windsurf and others):

```json
{
  "mcpServers": {
    "screenshot": {
      "url": "https://mcp.apify.com?tools=viridian_layout_ea2/website-screenshot-generator"
    }
  }
}
```

In Claude Code, run this once:

```bash
claude mcp add --transport http screenshot "https://mcp.apify.com?tools=viridian_layout_ea2/website-screenshot-generator"
```

Then ask, for example: *"Take mobile screenshots of these five competitor homepages and tell me
how their hero sections differ."*

## Notes

- Some sites show a bot check to automated browsers. Those pages are reported as blocked and are
  free; bot checks are never bypassed.
- Screenshot links work while the run's storage is kept (Apify keeps unnamed storage for your
  plan's retention period). Download the files to keep them longer.
- Only capture pages you have the right to use.
