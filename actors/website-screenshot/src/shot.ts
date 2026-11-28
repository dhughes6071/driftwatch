/**
 * Small helpers for the screenshot Actor: URL clean-up, record keys, and the
 * CSS that hides common cookie banners and chat widgets (hidden with CSS only;
 * nothing is clicked or accepted).
 */
import { createHash } from "node:crypto";

export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** A readable, unique key-value store key: "example-com-pricing-1a2b3c4d.png". */
export function recordKey(url: string, ext: string, salt = ""): string {
  const u = new URL(url);
  const slug = `${u.hostname.replace(/^www\./, "")}${u.pathname}`.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "page";
  const h = createHash("sha1").update(url + salt).digest("hex").slice(0, 8);
  return `${slug}-${h}.${ext}`;
}

export const COOKIE_SELECTORS = [
  "#onetrust-consent-sdk", "#onetrust-banner-sdk", "#CybotCookiebotDialog", "#CybotCookiebotDialogBodyUnderlay", ".cc-window", ".cc-banner",
  "#cookie-banner", ".cookie-banner", "#cookie-consent", ".cookie-consent", "#cookieConsent", ".cookieConsent", "#cookie-notice", ".cookie-notice",
  "#gdpr-cookie-message", ".gdpr", "#truste-consent-track", ".truste_overlay", ".fc-consent-root", "#usercentrics-root", "#didomi-host", ".qc-cmp2-container",
  "#hs-eu-cookie-confirmation", "#iubenda-cs-banner", ".osano-cm-window", "#termly-code-snippet-support", "[aria-label='cookieconsent']", "[id*='cookie-law']",
  "#intercom-container", ".intercom-lightweight-app", "#hubspot-messages-iframe-container", "#drift-widget", ".drift-frame-controller", "#crisp-chatbox", "#tidio-chat",
];

/** CSS that hides the given selectors (one bad selector doesn't break the rest). */
export function hideCss(selectors: string[]): string {
  return selectors
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => `${s} { display: none !important; visibility: hidden !important; }`)
    .join("\n");
}

/** Pages that are bot checks rather than the site. They are reported, never worked around. */
export function looksBlocked(title: string, status: number | null): boolean {
  return /just a moment|attention required|access denied|verify you are human|are you a robot|captcha/i.test(title) || status === 403 || status === 429;
}

export const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
};
export const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Analytics, ad and tracking hosts: invisible on the page, but they keep it "loading" for seconds. */
export const TRACKERS = /(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|facebook\.net|connect\.facebook\.com|hotjar\.com|segment\.(io|com)|mixpanel\.com|amplitude\.com|fullstory\.com|clarity\.ms|bat\.bing\.com|ads-twitter\.com|analytics\.tiktok\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|criteo\.(com|net)|taboola\.com|outbrain\.com|scorecardresearch\.com|quantserve\.com|newrelic\.com|nr-data\.net|optimizely\.com|adnxs\.com|rubiconproject\.com|pubmatic\.com|amazon-adsystem\.com|moatads\.com|chartbeat\.(com|net)|parsely\.com|branch\.io|braze\.com|intercomcdn\.com|doubleverify\.com|adsafeprotected\.com)$/i;
export const isTracker = (url: string) => {
  try {
    return TRACKERS.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
