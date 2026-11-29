/**
 * Kleinanzeigen.de parsing: search result pages and single ad pages.
 * Pure functions over HTML (linkedom), tested on saved pages.
 */
import { parseHTML } from "linkedom";

export const KA = "https://www.kleinanzeigen.de";

const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Keyword search link: "iPhone 15" -> https://www.kleinanzeigen.de/s-iphone-15/k0 */
export const keywordUrl = (q: string) => `${KA}/s-${slug(q)}/k0`;

/** A search link with page and price range set. Kleinanzeigen puts these as path segments ("seite:2", "preis:100:300"). */
export function pageUrl(link: string, page = 1, minPrice?: number, maxPrice?: number): string {
  const u = new URL(link);
  const parts = u.pathname.replace(/^\/s-/, "").split("/").filter(Boolean).filter((p) => !/^(seite|preis):/.test(p));
  const code = parts[parts.length - 1] ?? "k0";
  // Modifiers go before the keyword segment (when the code is k0…) or before the code.
  const at = /^k0/.test(code) && parts.length >= 2 ? parts.length - 2 : parts.length - 1;
  const mods: string[] = [];
  if (page > 1) mods.push(`seite:${page}`);
  if (minPrice != null || maxPrice != null) mods.push(`preis:${minPrice ?? ""}:${maxPrice ?? ""}`);
  parts.splice(Math.max(0, at), 0, ...mods);
  return `${KA}/s-${parts.join("/")}${u.search}`;
}

export function isSearchLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    return /(^|\.)kleinanzeigen\.de$/.test(u.hostname) && u.pathname.startsWith("/s-") && !u.pathname.startsWith("/s-anzeige/");
  } catch {
    return false;
  }
}

export const adIdOf = (raw: string) => raw.match(/\/s-anzeige\/[^/]+\/(\d+)-/)?.[1] ?? null;

const clean = (s: string | null | undefined) => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t : null;
};

/** "8.490 € VB" -> 8490, negotiable; "Zu verschenken" -> 0. */
export function parsePrice(raw: string | null | undefined) {
  const text = clean(raw);
  if (!text) return { price: null, priceText: null, negotiable: false, free: false };
  const free = /verschenken/i.test(text);
  const m = text.match(/([\d.]+)(?:,(\d{1,2}))?\s*€/);
  const price = free ? 0 : m ? Number(m[1].replace(/\./g, "") + (m[2] ? `.${m[2]}` : "")) : null;
  return { price, priceText: text, negotiable: /\bVB\b/.test(text), free };
}

/** "Heute, 23:48" / "Gestern, 10:05" / "25.11.2026" -> ISO date (Europe/Berlin day). */
export function parseDate(raw: string | null | undefined, now = new Date()): string | null {
  const t = clean(raw);
  if (!t) return null;
  const berlin = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "Europe/Berlin" }));
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const time = t.match(/(\d{1,2}):(\d{2})/);
  if (/^Heute/i.test(t) || /^Gestern/i.test(t)) {
    const b = berlin(now);
    if (/^Gestern/i.test(t)) b.setDate(b.getDate() - 1);
    return time ? `${day(b)}T${time[1].padStart(2, "0")}:${time[2]}` : day(b);
  }
  const m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

export interface Ad {
  adId: string;
  url: string;
  title: string | null;
  description: string | null;
  price: number | null;
  priceText: string | null;
  negotiable: boolean;
  free: boolean;
  zip: string | null;
  city: string | null;
  location: string | null;
  postedAt: string | null;
  isTopAd: boolean;
  shippingPossible: boolean;
  directBuy: boolean;
  sellerType: "commercial" | "private";
  shopName: string | null;
  shopUrl: string | null;
  image: string | null;
  imageCount: number | null;
  position: number;
}

export function parseSearch(html: string, now = new Date()): { ads: Ad[]; total: number | null; lastPage: number | null } | null {
  const { document } = parseHTML(html);
  const arts = [...document.querySelectorAll("article[data-adid]")];
  const total = Number(html.match(/von ([\d.]+) Ergebnis/)?.[1]?.replace(/\./g, "") ?? NaN);
  if (!arts.length && Number.isNaN(total)) return null;
  const pages = [...html.matchAll(/seite:(\d+)/g)].map((m) => Number(m[1]));
  const ads: Ad[] = [];
  for (const a of arts) {
    const id = a.getAttribute("data-adid")!;
    const href = a.getAttribute("data-href") ?? a.querySelector("h3 a")?.getAttribute("href") ?? "";
    const iconText = (name: string) => clean(a.querySelector(`svg[data-title="${name}"]`)?.parentElement?.textContent);
    const loc = iconText("locationOutline");
    const zip = loc?.match(/^(\d{5})\s+(.*)$/);
    let ld: any = null;
    try {
      ld = JSON.parse(a.querySelector('script[type="application/ld+json"]')?.textContent ?? "null");
    } catch {
      /* none */
    }
    const price = parsePrice([...a.querySelectorAll("p")].map((p) => p.textContent ?? "").find((t) => /€|verschenken/i.test(t) && t.length < 40));
    const shop = a.querySelector('a[href^="/pro/"]');
    const posted = iconText("calendarOutline");
    ads.push({
      adId: id,
      url: `${KA}${href}`,
      title: clean(a.querySelector("h3")?.textContent) ?? ld?.title ?? null,
      description: clean([...a.querySelectorAll("p")].map((p) => p.textContent ?? "").find((t) => t.length > 40)) ?? clean(ld?.description),
      ...price,
      zip: zip?.[1] ?? null,
      city: zip?.[2] ?? loc ?? null,
      location: loc,
      postedAt: parseDate(posted, now),
      isTopAd: !posted,
      shippingPossible: !!a.querySelector("[data-dhl-promotion]") || /Versand möglich/.test(a.textContent ?? ""),
      directBuy: !!a.querySelector('svg[data-title="sendMoneyOutline"]'),
      sellerType: shop ? "commercial" : "private",
      shopName: clean(shop?.getAttribute("title")?.replace(/^Zum shop\s*/i, "")) ?? null,
      shopUrl: shop ? `${KA}${shop.getAttribute("href")}` : null,
      image: ld?.contentUrl?.replace(/\$_\d+\.AUTO/, "$_59.AUTO") ?? a.querySelector("img")?.getAttribute("src") ?? null,
      imageCount: Number(clean(a.querySelector("[data-image-container] div")?.textContent)) || (a.querySelector('svg[data-title="cameraDisabled"]') ? 0 : null),
      position: ads.length + 1,
    });
  }
  return { ads, total: Number.isNaN(total) ? null : total, lastPage: pages.length ? Math.max(...pages) : null };
}

export function parseAd(html: string, now = new Date()) {
  if (!/viewad-title/.test(html)) return null;
  const { document } = parseHTML(html);
  const t = (sel: string) => clean(document.querySelector(sel)?.textContent);
  const attributes: Record<string, string> = {};
  for (const li of document.querySelectorAll("#viewad-details li, .addetailslist--detail")) {
    const k = clean(li.childNodes[0]?.textContent ?? "");
    const v = clean(li.querySelector("span")?.textContent);
    if (k && v && !(k in attributes)) attributes[k] = v;
  }
  const features = [...document.querySelectorAll("#viewad-configuration .checktag, .checktaglist .checktag")].map((x) => clean(x.textContent)).filter((x): x is string => !!x);
  const locality = t("#viewad-locality");
  const descEl = document.querySelector("#viewad-description-text");
  if (descEl) for (const br of descEl.querySelectorAll("br")) br.replaceWith("\n");
  const sellerSince = clean(html.match(/Aktiv seit\s*([\d.]+)/)?.[1]);
  // Each photo appears in two sizes; keep one per image id, at the larger size.
  const byId = new Map<string, string>();
  for (const i of document.querySelectorAll("#viewad-image, .galleryimage-element img, [data-imgsrc]")) {
    const src = i.getAttribute("data-imgsrc") ?? i.getAttribute("src");
    const id = src?.match(/images\/[0-9a-f]{2}\/([0-9a-f-]{36})/)?.[1];
    if (src && id && !byId.has(id)) byId.set(id, src.replace(/\$_\d+\.AUTO/, "$_59.AUTO"));
  }
  const images = [...byId.values()];
  const extra = t("#viewad-extra-info");
  return {
    title: t("#viewad-title")?.replace(/\s*(Reserviert|Gelöscht|Verkauft)\s*•?\s*/g, "").replace(/\s+\d[\d.]*\s*€.*$/, "") ?? null,
    fullDescription: descEl?.textContent?.replace(/[ \t]+/g, " ").replace(/\n /g, "\n").trim() || null,
    attributes,
    features,
    region: locality?.replace(/^\d{5}\s*/, "") ?? null,
    postedAt: parseDate(extra, now),
    sellerName: clean(document.querySelector("#viewad-contact .userprofile-vip")?.textContent),
    sellerKind: /Gewerblicher Nutzer/.test(html) ? "commercial" : /Privater Nutzer/.test(html) ? "private" : null,
    sellerBadges: [...document.querySelectorAll("#viewad-contact .userbadge-tag")].map((b) => clean(b.textContent)).filter((x): x is string => !!x),
    sellerSince,
    images,
    isReserved: /data-soldlabel/.test(html) && /Reserviert/.test(t("#viewad-title") ?? ""),
  };
}

/** Bot walls. Retried on another IP, never solved. */
export const isBlocked = (status: number, body: string) => status === 403 || status === 429 || (body.length < 20_000 && /captcha|Access Denied|Zugriff verweigert/i.test(body));
