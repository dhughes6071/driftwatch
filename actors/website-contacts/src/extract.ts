/**
 * Contact details from a web page's HTML: emails (mailto links, plain text,
 * "name [at] domain [dot] com", Cloudflare-protected addresses), phone
 * numbers (tel: links and schema.org data), social profiles, schema.org
 * organization data, and links worth following (contact, about, team,
 * imprint, legal pages).
 */

const decodeEntities = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** Cloudflare "email protection": hex string, first byte is the XOR key. */
export function decodeCfEmail(hex: string): string | null {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(out) ? out : null;
}

const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}/g;
// Addresses that are never a business's contact: tracking, placeholders, image names, platform internals.
const BAD_DOMAINS = /(^|\.)(sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|example\.(com|org|net)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|sentry\.wixpress\.com|godaddy\.com|mysite\.com|test\.com|w3\.org|schema\.org|googleusercontent\.com|cloudflare\.com|ingest\.sentry\.io)$/i;
const BAD_LOCAL = /^(your|name|email|user|username|someone|john\.?doe|jane\.?doe|first\.?last|example|test|noreply|no-reply|donotreply|do-not-reply)$/i;

export function cleanEmail(raw: string): string | null {
  const e = raw.trim().replace(/^mailto:/i, "").split("?")[0].replace(/[.,;:]+$/, "").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,24}$/.test(e)) return null;
  const [local, domain] = e.split("@");
  if (/\.(png|jpe?g|gif|webp|svg|avif|css|js|ico|bmp|tiff?)$/.test(e)) return null;
  if (/@\d+x\./.test(e) || /^\d+x$/.test(local)) return null;
  if (BAD_DOMAINS.test(domain) || BAD_LOCAL.test(local)) return null;
  if (/^[0-9a-f]{16,}$/.test(local)) return null; // hashes (e.g. Sentry keys)
  return e;
}

export interface PageContacts {
  emails: string[];
  phones: string[];
  socials: Record<string, string[]>;
  org: { name?: string; email?: string; telephone?: string; address?: string } | null;
  links: string[];
  title: string | null;
  siteName: string | null;
}

const SOCIAL: [string, RegExp][] = [
  ["facebook", /^https?:\/\/(www\.|m\.|business\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b|login|groups\/?$|events\/?$)[^?#\s"']+/i],
  ["instagram", /^https?:\/\/(www\.)?instagram\.com\/(?!p\/|reel\/|explore\/|accounts\/)[A-Za-z0-9_.]+\/?/i],
  ["linkedin", /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/(company|in|school)\/[^?#\s"']+/i],
  ["x", /^https?:\/\/(www\.)?(twitter|x)\.com\/(?!intent|share|home|search|hashtag|i\/)[A-Za-z0-9_]{1,15}\/?(?:[?#].*)?$/i],
  ["youtube", /^https?:\/\/(www\.|m\.)?youtube\.com\/(@[^/?#\s"']+|channel\/[^/?#\s"']+|c\/[^/?#\s"']+|user\/[^/?#\s"']+)/i],
  ["tiktok", /^https?:\/\/(www\.)?tiktok\.com\/@[^/?#\s"']+/i],
  ["pinterest", /^https?:\/\/([a-z]{2}\.)?pinterest\.[a-z.]+\/(?!pin\/)[A-Za-z0-9_]+\/?$/i],
  ["github", /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9-]+\/?$/i],
  ["threads", /^https?:\/\/(www\.)?threads\.(net|com)\/@[^/?#\s"']+/i],
  ["whatsapp", /^https?:\/\/(wa\.me|api\.whatsapp\.com\/send)\S*/i],
  ["telegram", /^https?:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_]{4,}/i],
];

/** Pages worth following for contact details, in many languages. */
export const CONTACT_WORDS = /contact|kontakt|contacto|contato|contatti|nous-contacter|about|uber-uns|ueber-uns|chi-siamo|quienes-somos|sobre|a-propos|team|equipe|impressum|imprint|legal|mentions-legales|aviso-legal|support|help|locations?|offices?|staff|people|leadership|get-in-touch|reach-us|connect/i;

function normPhone(s: string): string | null {
  const t = decodeEntities(s).replace(/^tel:/i, "").replace(/%20/g, " ").trim();
  const digits = t.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return t.replace(/[^\d+()\-. ]/g, "").trim();
}

/** Absolute http(s) link, or null. */
export function absolute(href: string, base: string): string | null {
  try {
    const u = new URL(decodeEntities(href.trim()), base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function extract(html: string, pageUrl: string): PageContacts {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const socials: Record<string, Set<string>> = {};
  const links: string[] = [];

  // Cloudflare-protected emails.
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e && cleanEmail(e)) emails.add(cleanEmail(e)!);
  }
  for (const m of html.matchAll(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi)) {
    const e = decodeCfEmail(m[1]);
    if (e && cleanEmail(e)) emails.add(cleanEmail(e)!);
  }
  // Links: mailto, tel, socials, pages to follow.
  for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const href = decodeEntities(m[1]).trim();
    if (/^mailto:/i.test(href)) {
      for (const part of href.replace(/^mailto:/i, "").split("?")[0].split(/[,;]/)) {
        const e = cleanEmail(decodeURIComponent(part));
        if (e) emails.add(e);
      }
      continue;
    }
    if (/^tel:/i.test(href)) {
      const p = normPhone(href);
      if (p) phones.add(p);
      continue;
    }
    const abs = absolute(href, pageUrl);
    if (!abs) continue;
    let social = false;
    for (const [name, re] of SOCIAL) {
      if (re.test(abs)) {
        (socials[name] ??= new Set()).add(abs.replace(/[?#].*$/, "").replace(/\/$/, ""));
        social = true;
        break;
      }
    }
    if (!social) {
      const text = m[2].replace(/<[^>]+>/g, " ");
      if (CONTACT_WORDS.test(new URL(abs).pathname) || CONTACT_WORDS.test(text.toLowerCase().replace(/\s+/g, "-"))) links.push(abs);
    }
  }
  // Plain-text emails (scripts and styles removed), including "name [at] domain [dot] com".
  const text = decodeEntities(html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
  const deob = text.replace(/\s*[[(]\s*(at|@)\s*[\])]\s*/gi, "@").replace(/\s*[[(]\s*(dot|\.)\s*[\])]\s*/gi, ".");
  for (const m of deob.matchAll(EMAIL)) {
    const e = cleanEmail(m[0]);
    if (e) emails.add(e);
  }
  // schema.org JSON-LD.
  let org: PageContacts["org"] = null;
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: any;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const nodes: any[] = [];
    const walk = (o: any) => {
      if (Array.isArray(o)) o.forEach(walk);
      else if (o && typeof o === "object") {
        nodes.push(o);
        if (o["@graph"]) walk(o["@graph"]);
      }
    };
    walk(data);
    for (const n of nodes) {
      const type = [].concat(n["@type"] ?? []).join(" ");
      if (!/Organization|LocalBusiness|Corporation|Store|Restaurant|Dentist|Attorney|Hotel|MedicalBusiness|ProfessionalService|Place/i.test(type)) continue;
      if (typeof n.email === "string" && cleanEmail(n.email)) emails.add(cleanEmail(n.email)!);
      if (typeof n.telephone === "string" && normPhone(n.telephone)) phones.add(normPhone(n.telephone)!);
      for (const s of [].concat(n.sameAs ?? [])) {
        if (typeof s !== "string") continue;
        for (const [name, re] of SOCIAL) if (re.test(s)) (socials[name] ??= new Set()).add(s.replace(/[?#].*$/, "").replace(/\/$/, ""));
      }
      const a = n.address;
      const address = typeof a === "string" ? a : a && typeof a === "object" ? [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, typeof a.addressCountry === "string" ? a.addressCountry : a.addressCountry?.name].filter(Boolean).join(", ") : undefined;
      const addr = address ? address.replace(/\s*\n\s*/g, ", ").replace(/,\s*,/g, ",").trim() : undefined;
      org = { ...(org ?? {}), ...(n.name && !org?.name ? { name: String(n.name) } : {}), ...(n.email ? { email: String(n.email) } : {}), ...(n.telephone ? { telephone: String(n.telephone) } : {}), ...(addr ? { address: addr } : {}) };
    }
  }
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const site = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1];
  return {
    emails: [...emails],
    phones: uniquePhones([...phones]),
    socials: Object.fromEntries(Object.entries(socials).map(([k, v]) => [k, [...v].slice(0, 5)])),
    org,
    links: [...new Set(links)],
    title: title ? decodeEntities(title).replace(/\s+/g, " ").trim() : null,
    siteName: site ? decodeEntities(site).trim() : null,
  };
}

/** example.com from www.example.com or shop.example.co.uk -> example.co.uk (good enough for "same site"). */
export function siteKey(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  const parts = h.split(".");
  const two = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(parts.slice(-2).join("."));
  return parts.slice(two ? -3 : -2).join(".");
}

/** A website from a URL, domain, or "domain.com/path". */
export function startUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** One entry per number: "(512) 669-5049" and "5126695049" are the same; the formatted one is kept. */
export function uniquePhones(list: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const p of list) {
    const digits = p.replace(/\D/g, "");
    const key = digits.slice(-10);
    const prev = byKey.get(key);
    // Prefer the version with formatting (spaces, dashes, brackets) or a country code.
    if (!prev || (/[\s\-().]/.test(p) && !/[\s\-().]/.test(prev)) || (p.startsWith("+") && !prev.startsWith("+"))) byKey.set(key, p);
  }
  return [...byKey.values()];
}
