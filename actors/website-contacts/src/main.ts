/**
 * Apify Actor entry point -- "Website Contact Scraper".
 *
 * One row per website: every email address, phone number and social profile
 * found on its homepage and its contact, about, team, imprint and legal pages,
 * plus the company name and address when the site publishes them. Websites
 * where nothing is found are free.
 *
 * MONETIZATION: pay-per-event, `website` per website with at least one
 * contact found.
 */
import { Actor, log } from "apify";
import { Fetcher } from "./fetch.ts";
import { extract, siteKey, startUrl, uniquePhones, type PageContacts } from "./extract.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["website", "domain"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/website-contact-scraper";
const EVENT = "website";

const uniq = <T,>(a: T[]) => [...new Set(a)];
const normalize = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").toLowerCase();
/** Contact pages first, then about/team, then legal pages. */
function score(u: string): number {
  const p = new URL(u).pathname.toLowerCase();
  if (/contact|kontakt|contacto|contato|contatti|get-in-touch|reach-us/.test(p)) return 3;
  if (/about|uber-uns|ueber-uns|team|staff|people|leadership|quienes|sobre|a-propos|chi-siamo/.test(p)) return 2;
  if (/impressum|imprint|legal|mentions/.test(p)) return 1.5;
  return 1;
}

interface Input {
  websites?: (string | { url?: string })[];
  maxPagesPerSite?: number;
  onlyWithEmail?: boolean;
  includeEmptyResults?: boolean;
  maxConcurrency?: number;
  maxResults?: number;
  proxyConfiguration?: Record<string, unknown>;
}

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const starts: string[] = [];
  const keys = new Set<string>();
  for (const w of input.websites ?? []) {
    const raw = typeof w === "string" ? w : w?.url ?? "";
    const u = startUrl(raw);
    if (!u) {
      if (raw.trim()) log.warning(`Not a website, skipped: ${raw}`);
      continue;
    }
    const k = siteKey(new URL(u).hostname);
    if (keys.has(k)) continue;
    keys.add(k);
    starts.push(u);
  }
  if (!starts.length) throw new Error("Add at least one website (example.com or https://example.com).");
  const perSite = Math.max(1, Math.min(30, Math.floor(input.maxPagesPerSite ?? 6)));
  const maxResults = Math.max(1, Math.floor(input.maxResults ?? 10_000));
  const workers = Math.max(1, Math.min(30, Math.floor(input.maxConcurrency ?? 25)));
  const keepEmpty = input.includeEmptyResults ?? true;

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  // Sites that refuse datacenter IPs with a plain 403/429 get one more try from a residential IP.
  // (A challenge page is never worked around; it is reported.)
  const userGroups: string[] = ((input.proxyConfiguration as any)?.apifyProxyGroups ?? []) as string[];
  const usesApify = (input.proxyConfiguration as any)?.useApifyProxy ?? true;
  const residential = usesApify && !userGroups.includes("RESIDENTIAL") && (Actor.isAtHome() || process.env.APIFY_TOKEN)
    ? await Actor.createProxyConfiguration({ useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] })
    : undefined;
  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, empty = 0, failed = 0, pagesTotal = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  async function pushPaid(row: Record<string, unknown>) {
    if (delivered >= maxResults) return;
    if (isPpe && Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) < 1) {
      budgetReached = true;
      return;
    }
    delivered++;
    const res = await Actor.pushData(row, EVENT);
    if (res?.eventChargeLimitReached) budgetReached = true;
  }

  async function one(f: Fetcher, start: string) {
    const host = new URL(start).hostname;
    const key = siteKey(host);
    const home = await f.getWithFallback(start);
    if ("error" in home) {
      failed++;
      if (keepEmpty) await Actor.pushData({ website: start, domain: key, emails: [], phones: [], socials: {}, error: home.error, scrapedAt: new Date().toISOString() });
      return;
    }
    const finalKey = siteKey(new URL(home.url).hostname);
    const sameSite = (u: string) => {
      const k = siteKey(new URL(u).hostname);
      return k === key || k === finalKey;
    };
    const pages: { url: string; c: PageContacts }[] = [{ url: home.url, c: extract(home.html, home.url) }];
    // Contact pages first, then the rest of the matching links, never the same page twice.
    const queue = [...new Set(pages[0].c.links.filter(sameSite))].sort((a, b) => score(b) - score(a));
    const seen = new Set([normalize(start), normalize(home.url)]);
    while (queue.length && pages.length < perSite && !outOfTime()) {
      const u = queue.shift()!;
      if (seen.has(normalize(u))) continue;
      seen.add(normalize(u));
      const p = await f.get(u);
      if ("error" in p || !sameSite(p.url)) continue;
      const c = extract(p.html, p.url);
      pages.push({ url: p.url, c });
      for (const l of c.links) if (sameSite(l) && !seen.has(normalize(l)) && !queue.includes(l)) queue.push(l);
    }
    pagesTotal += pages.length;
    const emails = uniq(pages.flatMap((p) => p.c.emails)).sort((a, b) => Number(b.endsWith(key)) - Number(a.endsWith(key)));
    const phones = uniquePhones(pages.flatMap((p) => p.c.phones));
    const socials: Record<string, string[]> = {};
    for (const p of pages) for (const [k, v] of Object.entries(p.c.socials)) socials[k] = uniq([...(socials[k] ?? []), ...v]).slice(0, 5);
    const org = pages.map((p) => p.c.org).find((o) => o?.name || o?.address) ?? null;
    // A plain /contact or /contact-us page first, then any page with "contact" in its path.
    const contactPage =
      pages.find((p) => /^\/(contact|contact-us|contactus|kontakt|contacto|contato|contatti)\/?$/i.test(new URL(p.url).pathname))?.url ??
      pages.find((p) => /contact|kontakt|contacto|contato|contatti/i.test(new URL(p.url).pathname))?.url ??
      null;
    const row = {
      website: start,
      finalUrl: home.url,
      domain: key,
      companyName: org?.name ?? pages[0].c.siteName ?? pages[0].c.title ?? null,
      emails,
      emailsOnDomain: emails.filter((e) => e.endsWith(`@${key}`) || e.endsWith(`.${key}`)),
      phones,
      socials,
      address: org?.address ?? null,
      contactPageUrl: contactPage,
      pagesCrawled: pages.map((p) => p.url),
      scrapedAt: new Date().toISOString(),
    };
    const found = emails.length > 0 || phones.length > 0 || Object.keys(socials).length > 0;
    if (found && (!input.onlyWithEmail || emails.length)) await pushPaid(row);
    else {
      empty++;
      if (keepEmpty) await Actor.pushData({ ...row, error: found ? "no email found" : "no contact details found" });
    }
  }

  const queue = [...starts];
  const fetchers: Fetcher[] = [];
  let processed = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, queue.length) }, async () => {
      const f = new Fetcher(proxy ? (sid) => proxy.newUrl(sid) : undefined, 20_000, residential ? (sid) => residential.newUrl(sid) : undefined);
      fetchers.push(f);
      for (let s = queue.shift(); s; s = queue.shift()) {
        if (done()) break;
        try {
          await one(f, s);
        } catch (err) {
          failed++;
          log.warning(`Skipped ${s}: ${err instanceof Error ? err.message : err}`);
        }
        if (++processed % 50 === 0) await Actor.setStatusMessage(`${processed} of ${starts.length} websites checked, ${delivered} with contacts.`);
      }
    }),
  );

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { websites: starts.length, withContacts: delivered, withoutContacts: empty, unreachable: failed, pagesCrawled: pagesTotal, requests: fetchers.reduce((n, f) => n + f.requests, 0), residentialFallbacks: fetchers.reduce((n, f) => n + f.residentialFallbacks, 0), stoppedBecause, finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} websites with contacts, ${empty} without, ${failed} unreachable (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  await Actor.exit(delivered > 0 ? `${delivered} websites with contact details. ${REVIEW_ASK}` : "No contact details found on these websites.");
}

