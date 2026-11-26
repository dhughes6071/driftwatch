/**
 * Reads the words of an ad from Google's ad preview script (the `previewUrl`,
 * displayads-formats.googleusercontent.com/ads/preview/content.js).
 *
 * The script embeds the rendered ad as an escaped HTML string. After
 * unescaping, the ad's visible text nodes come in reading order: display
 * URL(s), headline, description, then extras such as sitelinks ("Take the
 * Quiz for 50% Off"). Mapped against live previews, Nov 2026.
 *
 * Many text ads are stored by Google only as an image (`imageUrl`); those have
 * no words to read, and this returns null for them.
 */

export interface AdText {
  headline: string | null;
  description: string | null;
  displayUrl: string | null;
  extras: string[];
  /** Google's own AI summary of the advertiser's reviews, when the ad shows one (not the advertiser's words). */
  googleReviewSummary: string | null;
}

/** Google's preview chrome, not the advertiser's words. */
const BOILERPLATE = new Set(
  [
    "sponsored", "about this ad unit", "learn more", "more", "what customers love", "summarized with ai from reviews.",
    "top pages:", "single ad rendering service", "ads in aix rendering service", "ad", "ads", "why this ad?", "visit site",
    "close", "shop now", "call", "directions", "website",
  ],
);

/** Undo the JavaScript string escapes the HTML is wrapped in. */
export function unescapeJs(s: string): string {
  return s
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\\//g, "/")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");
}

const decodeEntities = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** Visible text nodes, in order, with Unicode direction marks removed. */
export function textNodes(script: string): string[] {
  const html = unescapeJs(script);
  const out: string[] = [];
  for (const m of html.matchAll(/>([^<>]{2,400})</g)) {
    const t = decodeEntities(m[1]).replace(/[⁦-⁩‎‏‪-‮]/g, "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    // Script and style fragments are not ad text.
    if (/[{};]|window\.|function\b|=>|\bthis\.|\bvar\b|\breturn\b/.test(t)) continue;
    if (/^[\W\d_]+$/.test(t)) continue;
    out.push(t);
  }
  return out;
}

const isUrlish = (t: string) => !/\s/.test(t) && /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(t);

export function parseAdText(script: string): AdText | null {
  const all = textNodes(script);
  // "What customers love", <Google's summary>, "More", "Summarized with AI from reviews."
  const lovedAt = all.findIndex((t) => /^what customers love$/i.test(t));
  const sumAt = lovedAt >= 0 && all.slice(lovedAt).some((t) => /^summarized with ai/i.test(t)) ? lovedAt + 1 : -1;
  const googleReviewSummary = sumAt > 0 ? all[sumAt] : null;
  const nodes = all.filter((t, i) => !BOILERPLATE.has(t.toLowerCase()) && i !== sumAt);
  // Drop repeats (a preview often shows the domain twice).
  const seen = new Set<string>();
  const uniq = nodes.filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
  const words = uniq.filter((t) => !isUrlish(t));
  if (!words.length) return null;
  const displayUrl = uniq.find(isUrlish) ?? null;
  const headline = words[0] ?? null;
  // The description is the first long line after the headline; shorter lines are sitelinks and extras.
  const rest = words.slice(1);
  const descIdx = rest.findIndex((t) => t.length >= 40);
  const description = descIdx >= 0 ? rest[descIdx] : null;
  const extras = rest.filter((_, i) => i !== descIdx).slice(0, 12);
  return { headline, description, displayUrl, extras, googleReviewSummary };
}
