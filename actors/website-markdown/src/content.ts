/**
 * Turns an HTML page into clean Markdown and plain text for AI and RAG use:
 * metadata, links, boilerplate removal (nav, footer, cookie banners, scripts),
 * then Mozilla Readability for the main content, with a fallback to the
 * cleaned page when Readability finds too little.
 */
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
// @ts-ignore -- no types shipped
import { gfm } from "turndown-plugin-gfm";

export const DEFAULT_REMOVE =
  "nav, footer, script, style, noscript, svg, iframe, form, button, dialog, [role=dialog], [role=navigation], [role=banner], [role=contentinfo], [aria-hidden=true], .cookie, .cookies, #cookie-banner, .cookie-banner, .cookie-consent, #onetrust-consent-sdk, .modal, .popup, .advert, .ads, .ad";

export type Mode = "readability" | "main" | "none";

export interface PageContent {
  title: string | null;
  description: string | null;
  author: string | null;
  languageCode: string | null;
  canonicalUrl: string | null;
  openGraph: Record<string, string>;
  markdown: string;
  text: string;
  links: string[];
  html?: string;
}

// linkedom has no table.rows, which the tables plugin reads: add it.
{
  const proto = Object.getPrototypeOf(parseHTML("<table></table>").document.querySelector("table"));
  if (!("rows" in proto))
    Object.defineProperty(proto, "rows", {
      get(this: any) {
        return [...this.querySelectorAll("tr")].filter((tr: any) => tr.closest("table") === this);
      },
    });
}

const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", emDelimiter: "*" });
turndown.use(gfm);
turndown.remove(["script", "style", "noscript", "iframe"] as any);
// Images: keep alt text and link, drop data: URIs.
turndown.addRule("img", {
  filter: "img",
  replacement: (_c, node: any) => {
    const src = node.getAttribute("src") ?? "";
    const alt = (node.getAttribute("alt") ?? "").replace(/[\[\]]/g, "");
    if (!src || src.startsWith("data:")) return alt ? alt : "";
    return `![${alt}](${src})`;
  },
});

// Links without text (heading anchors, icon links) are dropped; same-page #links become plain text.
turndown.addRule("emptyOrAnchorLink", {
  filter: (node: any) => node.nodeName === "A" && (!(node.textContent ?? "").trim() && !node.querySelector("img") || /^#/.test(node.getAttribute("href") ?? "")),
  replacement: (content) => content,
});

const meta = (doc: any, sel: string) => doc.querySelector(sel)?.getAttribute("content")?.trim() || null;

/** Absolute http(s) links on the page, without #fragments. */
function linksOf(doc: any, base: string): string[] {
  const out = new Set<string>();
  for (const a of doc.querySelectorAll("a[href]")) {
    const h = (a.getAttribute("href") ?? "").trim();
    if (!h || /^(mailto:|tel:|javascript:|#)/i.test(h)) continue;
    try {
      const u = new URL(h, base);
      if (!/^https?:$/.test(u.protocol)) continue;
      u.hash = "";
      out.add(u.toString());
    } catch {
      /* not a URL */
    }
  }
  return [...out];
}

/** Makes relative src/href absolute so Markdown links work outside the site. */
function absolutize(root: any, base: string) {
  for (const el of root.querySelectorAll("a[href], img[src]")) {
    const attr = el.tagName === "IMG" ? "src" : "href";
    const v = el.getAttribute(attr);
    if (!v || /^(data:|mailto:|tel:|#|javascript:)/i.test(v)) continue;
    try {
      el.setAttribute(attr, new URL(v, base).toString());
    } catch {
      /* leave it */
    }
  }
}

const tidy = (md: string) =>
  md
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/^(\s*)(-|\d+\.) {2,}/gm, "$1$2 ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function pageContent(html: string, url: string, opts: { remove?: string; mode?: Mode; keepHtml?: boolean } = {}): PageContent {
  const { document } = parseHTML(html);
  const base = document.querySelector("base[href]")?.getAttribute("href") ? new URL(document.querySelector("base[href]").getAttribute("href"), url).toString() : url;
  const og: Record<string, string> = {};
  for (const m of document.querySelectorAll('meta[property^="og:"]')) {
    const k = m.getAttribute("property").slice(3);
    const v = m.getAttribute("content");
    if (k && v) og[k] = v;
  }
  const canonicalRaw = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
  let canonical: string | null = null;
  try {
    canonical = canonicalRaw ? new URL(canonicalRaw, base).toString() : null;
  } catch {
    canonical = null;
  }
  const title = document.querySelector("title")?.textContent?.trim() || og.title || null;
  const links = linksOf(document, base);
  const out: PageContent = {
    title,
    description: meta(document, 'meta[name="description"]') ?? og.description ?? null,
    author: meta(document, 'meta[name="author"]'),
    languageCode: document.documentElement?.getAttribute("lang")?.trim() || null,
    canonicalUrl: canonical,
    openGraph: og,
    markdown: "",
    text: "",
    links,
  };

  absolutize(document, base);
  const remove = opts.remove ?? DEFAULT_REMOVE;
  if (remove.trim()) {
    for (const sel of remove.split(",").map((s) => s.trim()).filter(Boolean)) {
      try {
        for (const el of document.querySelectorAll(sel)) el.remove();
      } catch {
        /* a selector linkedom can't parse: skip it */
      }
    }
  }
  for (const t of document.querySelectorAll("table")) if (!t.querySelector("tr")) t.remove();
  const mode = opts.mode ?? "readability";
  const body = document.querySelector("body");
  const root = mode === "none" ? body : document.querySelector("main") ?? document.querySelector("article") ?? body;
  const rootText: string = (root?.textContent ?? "").replace(/\s+/g, " ").trim();
  // Work on DOM nodes throughout: no re-parsing of the HTML.
  let node: any = root;
  if (mode === "readability" && root) {
    const keep = root.cloneNode(true); // Readability changes the document
    node = keep;
    try {
      const art = new Readability(document as any, { charThreshold: 200, serializer: (el: any) => el } as any).parse() as any;
      // Keep Readability's result unless it threw away most of the page's text.
      if (art?.content && (art.textContent ?? "").trim().length >= Math.min(400, rootText.length * 0.25)) node = art.content;
    } catch {
      /* fall back to the cleaned page */
    }
  }
  let md = "";
  try {
    md = node ? turndown.turndown(node) : "";
  } catch {
    md = rootText;
  }
  const h1 = title && !/^#\s/m.test(md.slice(0, 400)) ? `# ${title}\n\n` : "";
  out.markdown = tidy(h1 + md);
  out.text = (node?.textContent ?? "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (opts.keepHtml) out.html = node?.innerHTML ?? "";
  return out;
}

/** "https://example.com/blog/**" style patterns -> RegExp (** = anything, * = anything but "/"). */
export function globToRegex(glob: string): RegExp {
  const esc = glob.trim().replace(/[.+^${}()|[\]\\?]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*");
  return new RegExp(`^${esc}$`, "i");
}

/** robots.txt rules for user-agent "*": a function telling whether a path may be crawled. */
export function robotsAllows(txt: string): (path: string) => boolean {
  const rules: { allow: boolean; re: RegExp; len: number }[] = [];
  let inStar = false, sawAgentLine = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!sawAgentLine) inStar = false;
      sawAgentLine = true;
      if (v === "*") inStar = true;
      continue;
    }
    sawAgentLine = false;
    if (!inStar || (k !== "allow" && k !== "disallow")) continue;
    if (!v) continue;
    const re = new RegExp("^" + v.replace(/[.+^{}()|[\]\\?]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$|\$$/, "$"));
    rules.push({ allow: k === "allow", re, len: v.length });
  }
  return (path: string) => {
    let best: { allow: boolean; len: number } | null = null;
    for (const r of rules) if (r.re.test(path) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
    return best ? best.allow : true;
  };
}

export function sitemapsInRobots(txt: string): string[] {
  return [...txt.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
}

/** <loc> entries of a sitemap; `index` is true for a sitemap of sitemaps. */
export function parseSitemap(xml: string): { urls: string[]; index: boolean } {
  const urls = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  return { urls, index: /<sitemapindex[\s>]/i.test(xml) };
}

/** The folder a start URL stands for: "/docs/", "/docs/index.html" and "/docs" are all "/docs". */
export const scopePath = (pathname: string) => pathname.replace(/\/(index\.\w+)?$|\/[^/]*\.(html?|php|aspx?)$/i, "") || "/";

/**
 * The new folder to stay within when a start URL redirects, or null to keep the old one.
 * Only on the same site, and never the home page: a deleted page that redirects home
 * must not turn a small crawl into the whole site.
 */
export function movedScope(from: string, to: string): string | null {
  const a = new URL(from), b = new URL(to);
  const host = (u: URL) => u.hostname.replace(/^www\./, "");
  const path = scopePath(b.pathname);
  return host(a) === host(b) && path !== "/" && path !== scopePath(a.pathname) ? path : null;
}
