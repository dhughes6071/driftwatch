/**
 * Amazon page parsing: search results, product pages and Best Sellers lists,
 * for every Amazon marketplace. Pure functions over HTML (linkedom), so they
 * can be tested on saved pages.
 */
import { parseHTML } from "linkedom";

export interface Marketplace {
  host: string;
  country: string; // proxy country: Amazon hides prices from IPs it can't ship to
  currency: string;
  language: string;
}

export const MARKETPLACES: Record<string, Marketplace> = {
  US: { host: "www.amazon.com", country: "US", currency: "USD", language: "en_US" },
  UK: { host: "www.amazon.co.uk", country: "GB", currency: "GBP", language: "en_GB" },
  DE: { host: "www.amazon.de", country: "DE", currency: "EUR", language: "de_DE" },
  FR: { host: "www.amazon.fr", country: "FR", currency: "EUR", language: "fr_FR" },
  IT: { host: "www.amazon.it", country: "IT", currency: "EUR", language: "it_IT" },
  ES: { host: "www.amazon.es", country: "ES", currency: "EUR", language: "es_ES" },
  NL: { host: "www.amazon.nl", country: "NL", currency: "EUR", language: "nl_NL" },
  BE: { host: "www.amazon.com.be", country: "BE", currency: "EUR", language: "fr_BE" },
  SE: { host: "www.amazon.se", country: "SE", currency: "SEK", language: "sv_SE" },
  PL: { host: "www.amazon.pl", country: "PL", currency: "PLN", language: "pl_PL" },
  IE: { host: "www.amazon.ie", country: "IE", currency: "EUR", language: "en_IE" },
  CA: { host: "www.amazon.ca", country: "CA", currency: "CAD", language: "en_CA" },
  MX: { host: "www.amazon.com.mx", country: "MX", currency: "MXN", language: "es_MX" },
  BR: { host: "www.amazon.com.br", country: "BR", currency: "BRL", language: "pt_BR" },
  AU: { host: "www.amazon.com.au", country: "AU", currency: "AUD", language: "en_AU" },
  JP: { host: "www.amazon.co.jp", country: "JP", currency: "JPY", language: "ja_JP" },
  IN: { host: "www.amazon.in", country: "IN", currency: "INR", language: "en_IN" },
  SG: { host: "www.amazon.sg", country: "SG", currency: "SGD", language: "en_SG" },
  AE: { host: "www.amazon.ae", country: "AE", currency: "AED", language: "en_AE" },
  SA: { host: "www.amazon.sa", country: "SA", currency: "SAR", language: "en_AE" },
  TR: { host: "www.amazon.com.tr", country: "TR", currency: "TRY", language: "tr_TR" },
};

export function marketplaceByHost(host: string): string | undefined {
  const h = host.toLowerCase().replace(/^(smile\.|m\.)/, "www.");
  const hh = h.startsWith("www.") ? h : `www.${h}`;
  return Object.keys(MARKETPLACES).find((k) => MARKETPLACES[k].host === hh);
}

export const SORTS: Record<string, string> = {
  featured: "relevanceblender",
  "price-low": "price-asc-rank",
  "price-high": "price-desc-rank",
  reviews: "review-rank",
  newest: "date-desc-rank",
  bestsellers: "exact-aware-popularity-rank",
};

export interface SearchOpts {
  keywords?: string;
  url?: string; // a search or category link to page through
  sort?: string;
  minPrice?: number;
  maxPrice?: number;
}

/** A search page URL. Prices go in whole currency units (Amazon's low-price/high-price). */
export function searchUrl(host: string, o: SearchOpts, page = 1): string {
  const u = o.url ? new URL(o.url) : new URL(`https://${host}/s`);
  if (!o.url) u.searchParams.set("k", o.keywords ?? "");
  if (o.sort && SORTS[o.sort]) u.searchParams.set("s", SORTS[o.sort]);
  if (o.minPrice != null) u.searchParams.set("low-price", String(o.minPrice));
  else if (o.url == null) u.searchParams.delete("low-price");
  if (o.maxPrice != null) u.searchParams.set("high-price", String(o.maxPrice));
  if (page > 1) u.searchParams.set("page", String(page));
  else u.searchParams.delete("page");
  for (const k of ["ref", "qid", "xpid", "dib", "dib_tag", "crid", "sprefix"]) u.searchParams.delete(k);
  return u.toString();
}

const ASIN = /^[A-Z0-9]{10}$/;

/** The page without scripts, styles, SVGs and comments: about a fifth of the size, so the DOM fits in memory. */
export const lean = (html: string) =>
  html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

export type Target =
  | { type: "product"; asin: string; marketplace: string }
  | { type: "search"; url: string; marketplace: string }
  | { type: "bestsellers"; url: string; marketplace: string };

/** What a pasted link is: a product, a search or category listing, or a Best Sellers list. */
export function classifyUrl(raw: string): Target | null {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const marketplace = marketplaceByHost(u.hostname);
  if (!marketplace) return null;
  const host = MARKETPLACES[marketplace].host;
  const asin = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|product-reviews)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase();
  if (asin) return { type: "product", asin, marketplace };
  if (/\/(zgbs|gp\/bestsellers|bestsellers|gp\/new-releases|gp\/movers-and-shakers|gp\/most-wished-for|gp\/most-gifted)(\/|$)/.test(u.pathname) || /\/(zgbs|zg)\//.test(u.pathname)) {
    u.searchParams.delete("pg");
    u.pathname = u.pathname.replace(/\/ref=[^/]*$/, "");
    return { type: "bestsellers", url: `https://${host}${u.pathname}${u.search}`, marketplace };
  }
  if (u.pathname === "/s" || u.pathname.startsWith("/s/") || u.searchParams.has("k") || u.searchParams.has("rh") || u.searchParams.has("node") || /\/b\/?$/.test(u.pathname) || u.pathname.startsWith("/b/")) {
    // Category pages (/b?node=...) list the same items as a search in that node.
    if (u.pathname !== "/s") {
      const node = u.searchParams.get("node");
      if (node && !u.searchParams.has("rh")) {
        const s = new URL(`https://${host}/s`);
        s.searchParams.set("rh", `n:${node}`);
        return { type: "search", url: s.toString(), marketplace };
      }
    }
    return { type: "search", url: `https://${host}/s${u.search}`, marketplace };
  }
  return null;
}

export const productUrl = (host: string, asin: string) => `https://${host}/dp/${asin}`;

/** Bot checks and error pages. They are retried on another IP, never solved. */
export function pageProblem(status: number, html: string): "blocked" | "not-found" | null {
  if (status === 404) return "not-found";
  if (status === 503 || status === 429 || status === 403) return "blocked";
  if (html.length < 6000 && /bm-verify|http-equiv="refresh"/i.test(html)) return "blocked";
  if (/\/errors\/validateCaptcha|api-services-support@amazon\.com|Type the characters you see in this image/i.test(html) && !/id="productTitle"|s-search-result|gridItemRoot/.test(html)) return "blocked";
  if (!html.trim()) return "blocked";
  return null;
}

/** "$1,299.99", "1.299,99 €", "￥1,980", "R$ 59,90" -> number. */
export function parsePrice(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw.replace(/\s| /g, "").replace(/[^\d.,-]/g, "");
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".");
  let n: string;
  if (lastComma > lastDot) {
    // "1.299,99" or "59,90" use a decimal comma; "1,980" (3 digits after) is a thousands comma.
    n = s.length - lastComma - 1 === 3 && lastDot < 0 ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  } else {
    n = s.length - lastDot - 1 === 3 && lastComma < 0 && s.split(".").length > 2 ? s.replace(/\./g, "") : s.replace(/,/g, "");
  }
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

const num = (s: string | null | undefined): number | null => {
  if (!s) return null;
  const m = s.replace(/ /g, " ").match(/(\d[\d.,\s]*)\s*([KkMm])?/);
  if (!m) return null;
  let v = Number(m[1].replace(/[.,\s](?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (m[2]) v *= /k/i.test(m[2]) ? 1000 : 1_000_000;
  return Number.isFinite(v) ? Math.round(v) : null;
};

const rating = (s: string | null | undefined): number | null => {
  const m = s?.match(/(\d+[.,]\d|\d)/);
  return m ? Number(m[1].replace(",", ".")) : null;
};

/** A price element (.a-price): the visible whole + fraction parts, since the hidden text is sometimes missing its decimal point. */
function priceOf(el: Element | null | undefined): { price: number | null; text: string | null } {
  if (!el) return { price: null, text: null };
  const whole = el.querySelector(".a-price-whole")?.textContent?.replace(/\D/g, "");
  const frac = el.querySelector(".a-price-fraction")?.textContent?.replace(/\D/g, "");
  const text = el.querySelector(".a-offscreen")?.textContent?.replace(/\s+/g, " ").trim() || null;
  if (whole) {
    const sym = el.querySelector(".a-price-symbol")?.textContent?.trim() ?? "";
    const v = Number(`${whole}${frac ? `.${frac}` : ""}`);
    const dec = el.querySelector(".a-price-decimal")?.textContent?.trim() || ".";
    const shown = frac ? `${whole}${dec}${frac}` : whole;
    return { price: Number.isFinite(v) ? v : parsePrice(text), text: text && parsePrice(text) === v ? text : sym && /^[^\d]/.test(text ?? sym) ? `${sym}${shown}` : `${shown} ${sym}`.trim() };
  }
  return { price: parsePrice(text), text };
}

const clean = (s: string | null | undefined): string | null => {
  const t = s?.replace(/[‎‏]/g, "").replace(/\s+/g, " ").trim();
  return t ? t : null;
};

/** The big image without size suffixes: ".../I/613+i9dtAML._AC_UY218_.jpg" -> ".../I/613+i9dtAML.jpg". */
export const fullImage = (src: string | null | undefined): string | null => (src ? src.replace(/\._[^/]*_\.(jpg|jpeg|png|webp|gif)$/i, ".$1") : null);

export interface SearchItem {
  asin: string;
  title: string | null;
  url: string;
  image: string | null;
  price: number | null;
  priceText: string | null;
  listPrice: number | null;
  unitPrice: string | null;
  rating: number | null;
  reviewsCount: number | null;
  boughtPastMonth: number | null;
  badge: string | null;
  isSponsored: boolean;
  delivery: string | null;
  position: number;
}

export interface SearchPage {
  items: SearchItem[];
  hasNext: boolean;
  totalText: string | null;
}

export function parseSearch(html: string, host: string): SearchPage | null {
  if (!/s-search-result|s-result-info-bar|s-no-outline|s-main-slot/.test(html)) return null;
  const { document } = parseHTML(lean(html));
  const items: SearchItem[] = [];
  for (const e of document.querySelectorAll('[data-component-type="s-search-result"]')) {
    const asin = e.getAttribute("data-asin") ?? "";
    if (!ASIN.test(asin)) continue;
    const pr = priceOf(e.querySelector('[data-cy="price-recipe"] .a-price:not(.a-text-price)') ?? e.querySelector(".a-price:not(.a-text-price)"));
    const listEl = e.querySelector('[data-cy="price-recipe"] .a-text-price[data-a-strike="true"] .a-offscreen');
    const unit = [...e.querySelectorAll('[data-cy="price-recipe"] .a-text-price')].map((x) => x.parentElement?.textContent ?? "").find((t) => /\//.test(t));
    const reviews = e.querySelector('[data-cy="reviews-block"] a[aria-label]:not([role="button"])')?.getAttribute("aria-label") ?? e.querySelector('[data-cy="reviews-block"] a[href*="customerReviews"]')?.textContent;
    const bought = [...e.querySelectorAll('[data-cy="reviews-block"] span')].map((x) => x.textContent ?? "").find((t) => /bought|gekauft|achet|vendu|comprad|acquist|vendid|購入/i.test(t));
    const delivery = textOf(e.querySelector('[data-cy="delivery-recipe"]'))?.replace(/Join Prime\s*/g, "").replace(/^to get\s*/, "").replace(/(\d)(Or )/g, "$1. $2") ?? null;
    items.push({
      asin,
      title: clean(e.querySelector("h2")?.getAttribute("aria-label") ?? e.querySelector("h2")?.textContent),
      url: productUrl(host, asin),
      image: fullImage(e.querySelector("img.s-image, [data-component-type='s-product-image'] img")?.getAttribute("src")),
      price: pr.price,
      priceText: pr.text,
      listPrice: parsePrice(listEl?.textContent),
      unitPrice: unit ? clean(unit.match(/\(([^)]*)\)/)?.[1]?.replace(/(\S+)\1/, "$1") ?? null) : null,
      rating: rating(e.querySelector('[data-cy="reviews-block"] .a-icon-alt, [data-cy="reviews-block"] i span')?.textContent),
      reviewsCount: num(reviews),
      boughtPastMonth: num(bought),
      badge: clean(e.querySelector(".a-badge-text, .a-badge-label-inner, [id^='DEAL_'] span span")?.textContent),
      isSponsored: !!e.querySelector(".puis-sponsored-label-text, .s-sponsored-label-text") || /\bSponsored\b|Gesponsert|Sponsoris|Patrocinado|Sponsorizzato/.test(e.querySelector(".puis-label-popover, .s-label-popover-default")?.textContent ?? ""),
      delivery,
      position: items.length + 1,
    });
  }
  const next = document.querySelector(".s-pagination-next");
  const hasNext = !!next && !next.classList.contains("s-pagination-disabled") && next.tagName === "A";
  return { items, hasNext, totalText: clean(document.querySelector('[data-component-type="s-result-info-bar"] h1 .a-section span, [data-component-type="s-result-info-bar"] .a-spacing-top-small span')?.textContent) };
}

export interface BestsellerItem {
  asin: string;
  rank: number;
  title: string | null;
  url: string;
  image: string | null;
  price: number | null;
  priceText: string | null;
  rating: number | null;
  reviewsCount: number | null;
}

export interface BestsellerPage {
  category: string | null;
  items: BestsellerItem[];
  /** Items listed in the page's data but not drawn yet (Amazon loads them as you scroll). */
  missing: { asin: string; rank: number }[];
  hasNext: boolean;
}

export function parseBestsellers(html: string, host: string): BestsellerPage | null {
  const { document } = parseHTML(lean(html));
  const rendered = new Map<string, BestsellerItem>();
  for (const g of document.querySelectorAll('[id="gridItemRoot"]')) {
    const asin = g.querySelector("[data-asin]")?.getAttribute("data-asin") ?? "";
    if (!ASIN.test(asin)) continue;
    const priceEl = g.querySelector(".a-price");
    const pr = priceEl ? priceOf(priceEl) : { price: null, text: null };
    if (pr.price == null) {
      const t = clean(g.querySelector("._cDEzb_p13n-sc-price_3mJ9Z, .p13n-sc-price, [class*='p13n-sc-price']")?.textContent);
      pr.price = parsePrice(t);
      pr.text = t;
    }
    const stars = g.querySelector("a[aria-label*='stars'], a[aria-label*='Sterne'], a[aria-label*='étoiles'], a[aria-label*='estrellas'], a[aria-label*='stelle']")?.getAttribute("aria-label");
    rendered.set(asin, {
      asin,
      rank: Number(g.querySelector(".zg-bdg-text, [class*='zg-bdg-text']")?.textContent?.replace(/\D/g, "") || g.querySelector("span")?.textContent?.replace(/\D/g, "") || 0),
      title: clean(g.querySelector("a[role='link'] span div, ._cDEzb_p13n-sc-css-line-clamp-3_g3dy1, [class*='line-clamp']")?.textContent ?? g.querySelector("img")?.getAttribute("alt")),
      url: productUrl(host, asin),
      image: fullImage(g.querySelector("img")?.getAttribute("src")),
      price: pr.price,
      priceText: pr.text,
      rating: rating(stars),
      reviewsCount: stars ? num(stars.split(/,\s*/).slice(1).join(" ")) : null,
    });
  }
  const all: { asin: string; rank: number }[] = [];
  const recs = html.match(/data-client-recs-list="([^"]+)"/)?.[1];
  if (recs) {
    try {
      const list = JSON.parse(recs.replace(/&quot;/g, '"').replace(/&amp;/g, "&")) as { id: string; metadataMap?: Record<string, string> }[];
      for (const r of list) if (ASIN.test(r.id)) all.push({ asin: r.id, rank: Number(r.metadataMap?.["render.zg.rank"] ?? 0) });
    } catch {
      /* fall back to the drawn items */
    }
  }
  if (!rendered.size && !all.length) return null;
  for (const a of all) {
    const r = rendered.get(a.asin);
    if (r && !r.rank) r.rank = a.rank;
  }
  const items = [...rendered.values()].sort((a, b) => a.rank - b.rank);
  const missing = all.filter((a) => !rendered.has(a.asin));
  const hasNext = [...document.querySelectorAll("a")].some((a) => /[?&]pg=2(&|$)/.test(a.getAttribute("href") ?? ""));
  const title = clean(document.title) || clean(document.querySelector("h1")?.textContent);
  // "Amazon Best Sellers: Best Kitchen & Dining", "Amazon Hot New Releases: The best-selling new & future releases in Toys & Games"
  const category = title
    ?.replace(/^Amazon(\.[a-z.]+)?[^:]*:\s*/i, "")
    .replace(/^(The\s+)?(best[- ]selling|most popular|biggest gainers|most wished|most gifted|top|Die beliebtesten|Die gefragtesten|Les meilleures|Los productos más|I prodotti più)\b.*\s+(in|dans|en|di)\s+/i, "")
    .replace(/^(Best Sellers|Bestseller|Meilleures ventes|Los más vendidos)\s*(in|en|dans|di|em)?\s*:?\s*/i, "")
    .replace(/^Best\s+/i, "")
    .trim();
  return { category: category || null, items, missing, hasNext };
}

export interface Product {
  asin: string;
  url: string;
  title: string | null;
  brand: string | null;
  authors: string[];
  price: number | null;
  priceText: string | null;
  listPrice: number | null;
  currency: string | null;
  availability: string | null;
  inStock: boolean;
  soldBy: string | null;
  shipsFrom: string | null;
  sellerId: string | null;
  rating: number | null;
  reviewsCount: number | null;
  ratingHistogram: Record<string, number> | null;
  boughtPastMonth: number | null;
  isAmazonsChoice: boolean;
  isBestSeller: boolean;
  coupon: string | null;
  delivery: string | null;
  categories: string[];
  bestSellersRank: { rank: number; category: string }[];
  features: string[];
  description: string | null;
  images: string[];
  variantAsins: string[];
  variants: { asin: string; values: Record<string, string> }[];
  attributes: Record<string, string>;
}

function textOf(el: Element | null | undefined): string | null {
  if (!el) return null;
  const c = el.cloneNode(true) as Element;
  for (const x of c.querySelectorAll("script, style, noscript")) x.remove();
  return clean(c.textContent);
}

function tableAttrs(document: Document, out: Record<string, string>) {
  // Technical details, product overview and "Product information" tables.
  for (const row of document.querySelectorAll("#productOverview_feature_div tr, #poExpander tr, table.prodDetTable tr, #productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr, #technicalSpecifications_section_1 tr, #tech tr")) {
    const k = clean(row.querySelector("th, td.a-span3, td:first-child")?.textContent)?.replace(/:$/, "");
    const v = textOf(row.querySelector("td:last-child"));
    if (k && v && k !== v && k.length < 80 && !(k in out) && !/Customer Reviews|Best Sellers Rank/i.test(k)) out[k] = v;
  }
  // Books and many EU pages use a bullet list instead.
  for (const li of document.querySelectorAll("#detailBullets_feature_div li, #detailBulletsWrapper_feature_div li, #rpi-attribute-values")) {
    const spans = li.querySelectorAll(".a-list-item > span");
    if (spans.length < 2) continue;
    const k = clean(spans[0].textContent)?.replace(/[\s:‏‎]+$/u, "");
    const v = clean(spans[1].textContent);
    if (k && v && k.length < 80 && !(k in out) && !/Customer Reviews|Best Sellers Rank/i.test(k)) out[k] = v;
  }
}

export function parseProduct(html: string, host: string, wantedAsin?: string): Product | null {
  if (!/id="productTitle"/.test(html)) return null;
  const { document } = parseHTML(lean(html));
  const asin = (html.match(/"(?:parentAsin|mediaAsin)"\s*:\s*"([A-Z0-9]{10})"/) && document.querySelector("#ASIN, input[name='ASIN']")?.getAttribute("value")) || html.match(/"currentAsin"\s*:\s*"([A-Z0-9]{10})"/)?.[1] || document.querySelector("[data-asin]")?.getAttribute("data-asin") || wantedAsin || "";

  // The buy box price, from the page's own JSON block when it's there.
  let price: number | null = null, priceText: string | null = null;
  const pj = html.match(/twister-plus-buying-options-price-data">(\{[\s\S]*?\})<\/div>/)?.[1];
  if (pj) {
    try {
      const d = JSON.parse(pj) as Record<string, { displayPrice?: string; priceAmount?: number; buyingOptionType?: string }[]>;
      const first = Object.values(d).flat().find((x) => x?.priceAmount != null && (x.buyingOptionType ?? "NEW") === "NEW") ?? Object.values(d).flat().find((x) => x?.priceAmount != null);
      if (first) {
        price = first.priceAmount ?? null;
        priceText = first.displayPrice ?? null;
      }
    } catch {
      /* fall back to the page */
    }
  }
  if (price == null) {
    const el = [...document.querySelectorAll("#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen, #corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen, .apexPriceToPay .a-offscreen, #price_inside_buybox, #newBuyBoxPrice, #price, #kindle-price, .slot-price .a-color-price")].find((x) => /\d/.test(x.textContent ?? ""));
    priceText = clean(el?.textContent);
    price = parsePrice(priceText);
  }
  const listText = [...document.querySelectorAll(".basisPrice .a-offscreen, #corePriceDisplay_desktop_feature_div .a-text-price[data-a-strike='true'] .a-offscreen, #listPrice, .a-price.a-text-price[data-a-strike='true'] .a-offscreen")].map((x) => x.textContent ?? "").find((t) => /\d/.test(t));

  const availability = textOf(document.querySelector("#availability > span, #availability .a-color-success, #availability .a-color-price, #availability")) ?? null;
  const unavailable = /currently unavailable|nicht verfügbar|indisponible|no disponible|non disponibile|out of stock/i.test((availability ?? "") + (textOf(document.querySelector("#outOfStock")) ?? ""));

  // "Ships from" / "Sold by" (or one combined "Shipper / Seller") in the buy box.
  const feature = (name: string) => {
    const el = [...document.querySelectorAll(`[offer-display-feature-name="${name}"]`)].find((e) => e.getAttribute("role") !== "heading");
    return clean(el?.querySelector(".offer-display-feature-text-message, span")?.textContent);
  };
  const combined = /Shipper\s*\/\s*Seller/i.test(document.querySelector('[offer-display-feature-name="desktop-merchant-info"][role="heading"]')?.textContent ?? "");
  const soldBy = feature("desktop-merchant-info") ?? clean(document.querySelector("#sellerProfileTriggerId, [tabular-attribute-name='Sold by'] .tabular-buybox-text")?.textContent);
  const shipsFrom = (combined ? soldBy : feature("desktop-fulfiller-info")) ?? clean(document.querySelector("[tabular-attribute-name='Ships from'] .tabular-buybox-text")?.textContent);
  const sellerId = html.match(/[?&]seller=([A-Z0-9]{10,16})/)?.[1] ?? html.match(/"merchantID"\s*:\s*"([A-Z0-9]{10,16})"/)?.[1] ?? html.match(/merchantId"\s*:\s*"([A-Z0-9]{10,16})"/)?.[1] ?? null;

  // Rows run 5 stars down to 1; each has a meter with the percentage.
  const hist: Record<string, number> = {};
  const rows = [...document.querySelectorAll("#histogramTable > li, #histogramTable tr")];
  rows.forEach((row, i) => {
    const v = row.querySelector("[aria-valuenow]")?.getAttribute("aria-valuenow") ?? row.querySelector("a[aria-label]")?.getAttribute("aria-label")?.match(/(\d{1,3})\s*(?:%|percent|Prozent|pour cent|por ciento|per cento)/i)?.[1];
    if (v != null && rows.length === 5) hist[String(5 - i)] = Number(v);
  });

  const bsr: { rank: number; category: string }[] = [];
  const bsrBlock = [...document.querySelectorAll("#productDetails_detailBullets_sections1 tr, #detailBulletsWrapper_feature_div li, #SalesRank, table.prodDetTable tr, #detailBullets_feature_div li")]
    .map((x) => textOf(x) ?? "")
    .find((t) => /Best Sellers Rank|Bestseller-Rang|Classement des meilleures ventes|Clasificación en los más vendidos|Posizione nella classifica Bestseller|売れ筋ランキング/i.test(t))
    ?.replace(/\([^)]*\)/g, " ")
    .replace(/^.*?(Rank|Rang|ventes|vendidos|Bestseller|ランキング)\s*:?\s*/i, "")
    .replace(/#|Nr\.\s?|nº\s?|n\.\s?(?=\d)/g, " ");
  if (bsrBlock) {
    // "166,780 in Electronics & Photo 1,810 in In-Ear Headphones" (one entry per "<number> in <category>").
    for (const m of bsrBlock.matchAll(/(\d[\d.,]*)\s+(?:in|en|dans|em|su|i)\s+(.+?)(?=\s+\d[\d.,]*\s+(?:in|en|dans|em|su|i)\s|$)/g)) {
      const rank = Number(m[1].replace(/[.,]/g, ""));
      const category = clean(m[2]);
      if (rank && category && !bsr.some((b) => b.category === category)) bsr.push({ rank, category });
    }
  }

  const images: string[] = [];
  const at = html.indexOf("'colorImages'");
  const start = at >= 0 ? html.indexOf("[", at) : -1;
  if (start > 0) {
    let depth = 0, end = start;
    for (; end < html.length && end < start + 200_000; end++) {
      if (html[end] === "[") depth++;
      else if (html[end] === "]" && --depth === 0) break;
    }
    try {
      for (const im of JSON.parse(html.slice(start, end + 1).replace(/\\'/g, "'")) as { hiRes?: string | null; large?: string }[]) {
        const src = im.hiRes || im.large;
        if (src && !images.includes(src)) images.push(src);
      }
    } catch {
      /* fall back to the main image */
    }
  }
  if (!images.length) {
    const main = document.querySelector("#landingImage, #imgBlkFront, #ebooksImgBlkFront");
    const dyn = main?.getAttribute("data-old-hires") || Object.keys(JSON.parse((main?.getAttribute("data-a-dynamic-image") || "{}").replace(/&quot;/g, '"')) as object).pop();
    if (dyn) images.push(dyn);
  }

  const variants: { asin: string; values: Record<string, string> }[] = [];
  const dvd = html.match(/"dimensionValuesDisplayData"\s*:\s*(\{[^}]*\})/)?.[1];
  const dims = html.match(/"dimensions"\s*:\s*(\[[^\]]*\])/)?.[1];
  const labels = html.match(/"variationDisplayLabels"\s*:\s*(\{[^}]*\})/)?.[1];
  if (dvd) {
    try {
      const map = JSON.parse(dvd) as Record<string, string[]>;
      const dimList = dims ? (JSON.parse(dims.replace(/,\s*\]/, "]")) as string[]) : [];
      const lab = labels ? (JSON.parse(labels) as Record<string, string>) : {};
      for (const [a, vals] of Object.entries(map)) {
        const values: Record<string, string> = {};
        vals.forEach((v, i) => (values[lab[dimList[i]] ?? dimList[i] ?? `option${i + 1}`] = v));
        variants.push({ asin: a, values });
      }
    } catch {
      /* no variants */
    }
  }

  const attributes: Record<string, string> = {};
  tableAttrs(document, attributes);

  const byline = clean(document.querySelector("#bylineInfo")?.textContent);
  let brand = attributes.Brand ?? attributes.Marke ?? attributes.Marque ?? attributes.Marca ?? attributes["Brand Name"] ?? null;
  if (!brand && byline) {
    brand = byline.replace(/^Visit the\s+|\s+Store$/g, "").replace(/^Brand:\s*/, "").replace(/^Besuche den\s+|-Store$/g, "").replace(/^Visiter la boutique\s+/, "").replace(/^Visita la tienda de\s+/, "").replace(/^Visita lo Store di\s+/, "");
    if (/^by\s/i.test(byline)) brand = clean(byline.replace(/^by\s+/i, "").split(/\(|Format:/)[0]);
  }

  const bought = clean(document.querySelector("#social-proofing-faceout-title-tk_bought")?.textContent);
  const description = textOf(document.querySelector("#productDescription")) ?? textOf(document.querySelector("#bookDescription_feature_div .a-expander-content, #bookDescription_feature_div")) ?? null;

  return {
    asin,
    url: productUrl(host, asin),
    title: clean(document.querySelector("#productTitle")?.textContent),
    brand: brand || null,
    authors: [...document.querySelectorAll("#bylineInfo .author a")].map((a) => clean(a.textContent)).filter((x): x is string => !!x),
    price,
    priceText,
    listPrice: parsePrice(listText),
    currency: MARKETPLACES[marketplaceByHost(host) ?? "US"]?.currency ?? null,
    availability: availability?.replace(/\{.*$/, "").trim() || null,
    inStock: price != null && !unavailable,
    soldBy,
    shipsFrom,
    sellerId,
    rating: rating(document.querySelector("#acrPopover")?.getAttribute("title") ?? document.querySelector("#acrPopover")?.textContent),
    reviewsCount: num(document.querySelector("#acrCustomerReviewText")?.textContent),
    ratingHistogram: Object.keys(hist).length ? hist : null,
    boughtPastMonth: num(bought),
    isAmazonsChoice: !!document.querySelector("#acBadge_feature_div .ac-badge-wrapper, #acBadge_feature_div .mvt-ac-badge-wrapper, .ac-badge-rectangle, .mvt-ac-badge-rectangle"),
    isBestSeller: !!document.querySelector("#zeitgeistBadge_feature_div .badge-wrapper, #zeitgeistBadge_feature_div .zg-badge-wrapper, #zeitgeistBadge_feature_div .zg-bf-badge-wrapper, #zeitgeistBadge_feature_div i.p13n-best-seller-badge"),
    coupon: clean(document.querySelector("#couponBadgeRegularVpc, #promoPriceBlockMessage_feature_div .couponLabelText, [id^='couponText']")?.textContent),
    delivery: textOf(document.querySelector("#mir-layout-DELIVERY_BLOCK-slot-PRIMARY_DELIVERY_MESSAGE_LARGE, #deliveryBlockMessage .a-text-bold"))?.replace(/Details$/, "").trim() || null,
    categories: [...document.querySelectorAll("#wayfinding-breadcrumbs_feature_div li a, #wayfinding-breadcrumbs_container li a")].map((a) => clean(a.textContent)).filter((x): x is string => !!x),
    bestSellersRank: bsr,
    features: [...document.querySelectorAll("#feature-bullets li:not(#replacementPartsFitmentBullet) span.a-list-item, #productFactsDesktopExpander li span.a-list-item")].map((x) => clean(x.textContent)).filter((x): x is string => !!x && x.length > 1),
    description,
    images,
    variantAsins: variants.map((v) => v.asin),
    variants,
    attributes,
  };
}
