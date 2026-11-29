/**
 * Apify Actor entry point -- "Google Ads Transparency Scraper".
 *
 * Give it brand names, websites, advertiser ids or Transparency Center links;
 * get every ad those advertisers ran on Google (Search, YouTube, Shopping,
 * Maps, Play), with formats, first/last shown dates and creative previews,
 * optionally with each ad's variations, countries and payer.
 *
 * MONETIZATION: pay-per-event. `ad` per ad delivered, `ad-details` per ad
 * whose details were fetched, `advertiser` per row in advertiser mode.
 */
import { Actor, log } from "apify";
import {
  FORMATS, GatClient, PLATFORMS, creativesRequest, detailsRequest, parseCreativePage, parseDetails,
  parseSuggestions, regionCode, regionId, suggestionsRequest, type Ad, type AdvertiserHit, type CreativeFilters,
} from "./gat.ts";
import { classify, dateWindow, type Target } from "./input.ts";
import { parseAdText, type AdText } from "./adtext.ts";
import { MONITOR_STORE, SeenAds, monitorKey, type MonitorState } from "./monitor.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["creativeId", "advertiserId"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/google-ads-transparency-scraper";

interface Input {
  queries?: string[];
  region?: string;
  platform?: string;
  adFormat?: string;
  shownFrom?: string;
  shownUntil?: string;
  resultType?: "ads" | "advertisers";
  maxAdsPerAdvertiser?: number;
  maxAdvertisersPerName?: number;
  maxResults?: number;
  includeDetails?: boolean;
  includeAdText?: boolean;
  onlyNewAds?: boolean;
  monitorName?: string;
  proxyConfiguration?: Record<string, unknown>;
}

const PAGE = 100;
const DETAIL_WORKERS = 4;

await Actor.init();
try {
  await run((await Actor.getInput<Input>()) ?? {});
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  log.error(`Actor failed: ${msg}`);
  await Actor.fail(msg);
}

async function run(input: Input) {
  const targets = [...new Map((input.queries ?? []).map(classify).filter((t): t is Target => !!t).map((t) => [JSON.stringify(t), t])).values()];
  if (!targets.length) throw new Error("Add at least one brand name, website, advertiser id (AR…) or Ads Transparency Center link under Queries.");

  const region = regionId(input.region);
  const platformName = (input.platform ?? "ALL").toUpperCase();
  const platform = platformName === "ALL" ? null : (PLATFORMS as Record<string, number>)[platformName] ?? null;
  const formatName = (input.adFormat ?? "ALL").toUpperCase();
  const format = formatName === "ALL" ? null : (FORMATS as Record<string, number>)[formatName] ?? null;
  const { from, to } = dateWindow(input.shownFrom, input.shownUntil);
  const resultType = input.resultType ?? "ads";
  const perAdvertiser = Math.max(1, input.maxAdsPerAdvertiser ?? 100);
  const perName = Math.max(1, Math.min(10, input.maxAdvertisersPerName ?? 3));
  const maxResults = Math.max(1, input.maxResults ?? 1000);
  const includeDetails = !!input.includeDetails && resultType === "ads";
  const includeAdText = !!input.includeAdText && resultType === "ads";
  const regionLabel = region ? regionCode(region) : null;
  const base: CreativeFilters = { region, platform, format, from, to };

  const proxy = await Actor.createProxyConfiguration(
    (input.proxyConfiguration as any) ?? { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] },
  );
  const newClient = () => new GatClient({ proxyUrl: proxy ? (s) => proxy.newUrl(s) : undefined, log: (m) => log.debug(m) });
  const client = newClient();

  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(45_000, Math.max(8_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);

  // "Only new ads": remember delivered ad ids per search.
  const monitor = input.onlyNewAds && resultType === "ads" ? await Actor.openKeyValueStore(MONITOR_STORE) : null;
  const key = monitor ? monitorKey([targets.map((t) => t.query.toLowerCase()).sort(), region, platform, format, from, to, perName], input.monitorName) : null;
  const prev = monitor && key ? await monitor.getValue<MonitorState>(key) : null;
  const seen = monitor ? new SeenAds(prev) : null;
  if (monitor) log.info(prev ? `Only new ads: skipping ${seen!.size.toLocaleString()} ads this search already delivered.` : "Only new ads: first run of this search, so every matching ad is new.");

  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0;
  let budgetReached = false;
  const perTarget: Record<string, unknown>[] = [];
  const runSeen = new Set<string>();
  const now = () => new Date().toISOString();

  /**
   * Push a batch, charging per item; returns how many were pushed. The count comes from the
   * budget check before the push, not from the charge result: the owner's own runs are never
   * charged (chargedCount 0), and counting from that broke the caps on 26 Nov 2026.
   */
  async function push(items: Record<string, unknown>[], event: string): Promise<number> {
    let n = Math.min(items.length, maxResults - delivered);
    if (isPpe && n > 0) {
      const room = Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(event);
      if (room < n) {
        n = Math.max(0, Math.floor(room));
        budgetReached = true;
      }
    }
    if (n <= 0) return 0;
    const res = await Actor.pushData(items.slice(0, n), event);
    if (res?.eventChargeLimitReached) budgetReached = true;
    delivered += n;
    return n;
  }
  const done = () => budgetReached || delivered >= maxResults || outOfTime();

  /** Brand name -> the largest matching advertisers. */
  async function resolveName(name: string): Promise<AdvertiserHit[]> {
    let hits = parseSuggestions(await client.rpc("SearchService/SearchSuggestions", suggestionsRequest(name)));
    // Google's lookup is literal: "Hello Fresh" finds nothing, "HelloFresh" finds the company.
    if (!hits.length && /\s/.test(name.trim())) hits = parseSuggestions(await client.rpc("SearchService/SearchSuggestions", suggestionsRequest(name.replace(/\s+/g, ""))));
    // Whole-word matches first ("Nike, Inc." for "nike", not "Nikena"), then the advertisers with the most ads.
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const q = norm(name);
    const flat = (x: string) => x.replace(/ /g, "");
    const score = (h: AdvertiserHit) => {
      const n = norm(h.advertiserName ?? "");
      return ` ${n} `.includes(` ${q} `) || flat(n) === flat(q) ? 2 : flat(n).includes(flat(q)) ? 1 : 0;
    };
    if (!hits.length) return [];
    const ranked = hits.sort((a, b) => score(b) - score(a) || (b.adCountMax ?? 0) - (a.adCountMax ?? 0));
    const best = score(ranked[0]);
    // When there are whole-word matches, partial ones are usually other companies.
    return ranked.filter((h) => best < 2 || score(h) >= 2).slice(0, perName);
  }

  async function details(ads: Ad[]): Promise<Map<string, ReturnType<typeof parseDetails>>> {
    const out = new Map<string, ReturnType<typeof parseDetails>>();
    const queue = [...ads];
    const workers = Array.from({ length: Math.min(DETAIL_WORKERS, queue.length) }, () => newClient());
    await Promise.all(
      workers.map(async (c) => {
        for (let ad = queue.shift(); ad; ad = queue.shift()) {
          if (outOfTime()) return;
          try {
            out.set(ad.creativeId, parseDetails(await c.rpc("LookupService/GetCreativeById", detailsRequest(ad.advertiserId, ad.creativeId, region))));
          } catch (err) {
            log.warning(`Details for ${ad.creativeId} unavailable: ${err instanceof Error ? err.message : err}`);
          }
        }
      }),
    );
    return out;
  }

  /** The words of each ad that has a preview script (ads Google stores only as an image have none). */
  async function adTexts(ads: Ad[]): Promise<Map<string, AdText>> {
    const out = new Map<string, AdText>();
    const queue = ads.filter((a) => a.previewUrl);
    const workers = Array.from({ length: Math.min(DETAIL_WORKERS, queue.length) }, () => newClient());
    await Promise.all(
      workers.map(async (c) => {
        for (let ad = queue.shift(); ad; ad = queue.shift()) {
          if (outOfTime()) return;
          try {
            const t = parseAdText(await c.getText(ad.previewUrl!));
            if (t) out.set(ad.creativeId, t);
          } catch (err) {
            log.warning(`Ad text for ${ad.creativeId} unavailable: ${err instanceof Error ? err.message : err}`);
          }
        }
      }),
    );
    return out;
  }

  /** Page through one advertiser's (or domain's) ads. */
  async function collectAds(filters: CreativeFilters, label: Record<string, unknown>) {
    let token: string | undefined;
    let got = 0;
    let total: [number | null, number | null] = [null, null];
    while (!done() && got < perAdvertiser) {
      const page = parseCreativePage(await client.rpc("SearchService/SearchCreatives", creativesRequest(filters, PAGE, token)), regionLabel);
      if (total[0] == null) total = [page.totalMin, page.totalMax];
      // Each ad once per run (two queries can reach the same ad), and never one a monitored search already delivered.
      let fresh = page.ads.filter((a) => !runSeen.has(a.creativeId) && !seen?.has(a.creativeId));
      fresh = fresh.slice(0, perAdvertiser - got);
      const det = includeDetails && fresh.length ? await details(fresh) : null;
      const txt = includeAdText && fresh.length ? await adTexts(fresh) : null;
      const rows = fresh.map((a) => ({
        ...label,
        ...a,
        regionFilter: regionLabel ?? "anywhere",
        platformFilter: platformName,
        ...(det ? (det.get(a.creativeId) ?? { variationCount: null, variationPreviewUrls: [], shownIn: [], paidBy: null }) : {}),
        ...(txt
          ? (() => {
              const t = txt.get(a.creativeId);
              return { adHeadline: t?.headline ?? null, adDescription: t?.description ?? null, adDisplayUrl: t?.displayUrl ?? null, adExtras: t?.extras ?? [], googleReviewSummary: t?.googleReviewSummary ?? null };
            })()
          : {}),
        scrapedAt: now(),
      }));
      const accepted = await push(rows, "ad");
      if (det && accepted) {
        const withDetails = rows.slice(0, accepted).filter((r) => det.has(r.creativeId)).length;
        if (withDetails) {
          const c = await Actor.charge({ eventName: "ad-details", count: withDetails });
          if (c?.eventChargeLimitReached) budgetReached = true;
        }
      }
      if (txt && accepted) {
        const withText = rows.slice(0, accepted).filter((r) => txt.has(r.creativeId)).length;
        if (withText) {
          const c = await Actor.charge({ eventName: "ad-text", count: withText });
          if (c?.eventChargeLimitReached) budgetReached = true;
        }
      }
      for (const r of rows.slice(0, accepted)) {
        runSeen.add(r.creativeId);
        seen?.add(r.creativeId, now());
      }
      got += accepted;
      if (accepted < rows.length || !page.nextPageToken || !page.ads.length) break;
      token = page.nextPageToken;
    }
    return { delivered: got, adCountMin: total[0], adCountMax: total[1] };
  }

  for (const t of targets) {
    if (done()) break;
    try {
      if (t.kind === "creative") {
        const d = parseDetails(await client.rpc("LookupService/GetCreativeById", detailsRequest(t.advertiserId, t.creativeId, region)));
        const n = await push([{ query: t.query, targetType: "ad link", advertiserId: t.advertiserId, creativeId: t.creativeId, adUrl: `https://adstransparency.google.com/advertiser/${t.advertiserId}/creative/${t.creativeId}`, ...d, scrapedAt: now() }], "ad");
        if (n) await Actor.charge({ eventName: "ad-details", count: 1 });
        perTarget.push({ query: t.query, type: "ad link", delivered: n });
        continue;
      }

      // Who to scrape for this query.
      let advertisers: Partial<AdvertiserHit>[] = [];
      if (t.kind === "advertiser") advertisers = [{ advertiserId: t.advertiserId }];
      if (t.kind === "name") {
        advertisers = await resolveName(t.name);
        if (!advertisers.length) log.warning(`No advertiser on Google's Ads Transparency Center matches "${t.name}". Try their website instead (e.g. example.com).`);
        else log.info(`"${t.name}" → ${advertisers.map((a) => `${a.advertiserName} (${a.advertiserId}, ${a.adCountMin === a.adCountMax ? a.adCountMax : `${a.adCountMin}–${a.adCountMax}`} ads)`).join("; ")}`);
      }

      if (resultType === "advertisers") {
        if (t.kind === "domain") {
          // Advertisers running ads that point to this website.
          const counts = new Map<string, { name: string | null; ads: number }>();
          let token: string | undefined;
          for (let pages = 0; pages < 10 && !outOfTime(); pages++) {
            const page = parseCreativePage(await client.rpc("SearchService/SearchCreatives", creativesRequest({ ...base, domain: t.domain }, 100, token)), regionLabel);
            for (const a of page.ads) {
              const c = counts.get(a.advertiserId) ?? { name: a.advertiserName, ads: 0 };
              c.ads++;
              counts.set(a.advertiserId, c);
            }
            if (!page.nextPageToken) break;
            token = page.nextPageToken;
          }
          const rows = [...counts].map(([id, c]) => ({ query: t.query, targetType: "website", domain: t.domain, advertiserId: id, advertiserName: c.name, adsSeenForWebsite: c.ads, advertiserUrl: `https://adstransparency.google.com/advertiser/${id}`, scrapedAt: now() }));
          perTarget.push({ query: t.query, type: "website", delivered: await push(rows, "advertiser") });
          continue;
        }
        const rows: Record<string, unknown>[] = [];
        for (const a of advertisers) {
          if (outOfTime()) break;
          // One small request gives the advertiser's name and ad count under the chosen filters.
          const page = parseCreativePage(await client.rpc("SearchService/SearchCreatives", creativesRequest({ ...base, advertiserIds: [a.advertiserId!] }, 1)), regionLabel);
          rows.push({
            query: t.query,
            targetType: t.kind === "name" ? "brand name" : "advertiser id",
            advertiserId: a.advertiserId,
            advertiserName: a.advertiserName ?? page.ads[0]?.advertiserName ?? null,
            advertiserCountry: a.advertiserCountry ?? null,
            verified: a.verified ?? null,
            adCountMin: page.totalMin,
            adCountMax: page.totalMax,
            runsAdsNow: page.ads.length > 0,
            latestAdShown: page.ads[0]?.lastShown ?? null,
            advertiserUrl: `https://adstransparency.google.com/advertiser/${a.advertiserId}${regionLabel ? `?region=${regionLabel}` : ""}`,
            scrapedAt: now(),
          });
        }
        perTarget.push({ query: t.query, type: t.kind, delivered: await push(rows, "advertiser") });
        continue;
      }

      if (t.kind === "domain") {
        const r = await collectAds({ ...base, domain: t.domain }, { query: t.query, targetType: "website" });
        perTarget.push({ query: t.query, type: "website", ...r });
        log.info(`${t.domain}: ${r.delivered} ads delivered (Google reports ${r.adCountMin ?? "?"}–${r.adCountMax ?? "?"}).`);
        continue;
      }
      for (const a of advertisers) {
        if (done()) break;
        const r = await collectAds({ ...base, advertiserIds: [a.advertiserId!] }, { query: t.query, targetType: t.kind === "name" ? "brand name" : "advertiser id" });
        perTarget.push({ query: t.query, type: t.kind, advertiserId: a.advertiserId, ...r });
        log.info(`${a.advertiserName ?? a.advertiserId}: ${r.delivered} ads delivered (Google reports ${r.adCountMin ?? "?"}–${r.adCountMax ?? "?"} under these filters).`);
      }
    } catch (err) {
      // One target that Google won't answer is skipped, not fatal to the run.
      const msg = err instanceof Error ? err.message : String(err);
      log.warning(`Skipped "${t.query}": ${msg}`);
      perTarget.push({ query: t.query, error: msg });
    }
  }

  if (monitor && key && seen) await monitor.setValue(key, seen.toState(prev));

  const stoppedBecause = budgetReached ? "charging_limit" : delivered >= maxResults ? "maxResults" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", {
    delivered,
    stoppedBecause,
    resultType,
    filters: { region: regionLabel ?? "anywhere", platform: platformName, adFormat: formatName, from, to },
    targets: perTarget,
    requests: client.requests,
    ipSwitches: client.rotations,
    finishedAt: now(),
  });
  const unit = resultType === "advertisers" ? "advertisers" : "ads";
  log.info(`Done. ${delivered} ${unit} delivered (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  const failedAll = perTarget.length > 0 && perTarget.every((t) => "error" in t);
  if (failedAll) throw new Error("Google didn't answer for any of the queries. Please try again in a few minutes.");
  await Actor.exit(
    timeLimited ? `Stopped early to stay inside the run's time limit: ${delivered} ${unit} delivered.`
      : delivered > 0 ? `${delivered} ${unit} delivered. ${REVIEW_ASK}`
      : `No ${unit} found for these queries and filters. Try a wider date range, another region, or the advertiser's website.`,
  );
}
