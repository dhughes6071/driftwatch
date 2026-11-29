/**
 * Apify Actor entry point -- "Website Screenshot Generator".
 *
 * Screenshots of web pages with a real Chromium browser: full page or the
 * visible area, desktop or mobile, PNG, JPEG or PDF, one element only,
 * dark mode, cookie banners hidden, lazy images loaded by scrolling. Images
 * go to the run's key-value store; the dataset row has a link to each.
 *
 * MONETIZATION: pay-per-event, `screenshot` per page captured. Pages that
 * fail to load or show a bot check are free.
 */
import { Actor, log } from "apify";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { COOKIE_SELECTORS, DESKTOP_UA, MOBILE, hideCss, isTracker, looksBlocked, normalizeUrl, recordKey } from "./shot.ts";
import { restartGuard } from "./resume.ts";

// Rows already delivered before Apify restarted this run are not pushed or charged again.
restartGuard(["url"]);

const REVIEW_ASK = "Found this useful? A short review on the Store page helps others find it: https://apify.com/viridian_layout_ea2/website-screenshot-generator";
const EVENT = "screenshot";
const LAUNCH_ARGS = ["--disable-dev-shm-usage", "--no-sandbox", "--disable-gpu", "--disable-extensions", "--mute-audio", "--autoplay-policy=user-gesture-required", "--disable-background-networking", "--disable-sync"];

interface Input {
  urls?: (string | { url?: string })[];
  format?: "png" | "jpeg" | "pdf";
  jpegQuality?: number;
  fullPage?: boolean;
  maxHeight?: number;
  device?: "desktop" | "mobile";
  viewportWidth?: number;
  viewportHeight?: number;
  scale?: number;
  waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
  delay?: number;
  scrollToBottom?: boolean;
  selector?: string;
  hideCookieBanners?: boolean;
  selectorsToHide?: string;
  darkMode?: boolean;
  timeoutSecs?: number;
  maxConcurrency?: number;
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
  const urls: string[] = [];
  for (const u of input.urls ?? []) {
    const raw = typeof u === "string" ? u : u?.url ?? "";
    const n = normalizeUrl(raw);
    if (n) urls.push(n);
    else if (raw.trim()) log.warning(`Not a web address, skipped: ${raw}`);
  }
  if (!urls.length) throw new Error("Add at least one URL (for example https://apify.com).");
  const format = input.format ?? "png";
  const fullPage = input.fullPage ?? true;
  const mobile = input.device === "mobile";
  const width = Math.max(200, Math.min(3840, Math.floor(input.viewportWidth ?? 1280)));
  const height = Math.max(200, Math.min(4320, Math.floor(input.viewportHeight ?? 800)));
  const maxHeight = Math.max(1000, Math.min(30_000, Math.floor(input.maxHeight ?? 10_000)));
  const scale = Math.max(1, Math.min(3, Number(input.scale ?? 1)));
  const waitUntil = input.waitUntil ?? "load";
  const delay = Math.max(0, Math.min(60_000, Math.floor(input.delay ?? 0)));
  const timeout = Math.max(10, Math.min(180, Math.floor(input.timeoutSecs ?? 45))) * 1000;
  const workers = Math.max(1, Math.min(20, Math.floor(input.maxConcurrency ?? 6)));
  const hide = [...((input.hideCookieBanners ?? true) ? COOKIE_SELECTORS : []), ...(input.selectorsToHide ?? "").split(/[\n,]/)];
  const css = hideCss(hide);

  const proxy = await Actor.createProxyConfiguration((input.proxyConfiguration as any) ?? { useApifyProxy: true });
  const store = await Actor.openKeyValueStore();
  const isPpe = Actor.getChargingManager().getPricingInfo().isPayPerEvent;
  let delivered = 0, failed = 0, blocked = 0;
  let budgetReached = false;
  const timeoutAt = Actor.getEnv().timeoutAt?.getTime() ?? Infinity;
  const softStop = timeoutAt - Math.min(60_000, Math.max(10_000, (timeoutAt - Date.now()) * 0.2));
  let timeLimited = false;
  const outOfTime = () => (Date.now() > softStop ? (timeLimited = true) : false);

  // "per-context" lets every page use its own proxy session (its own IP).
  let browser: Browser = await chromium.launch({ headless: true, proxy: proxy ? { server: "per-context" } : undefined, args: LAUNCH_ARGS });
  const ensureBrowser = async () => {
    if (!browser.isConnected()) browser = await chromium.launch({ headless: true, proxy: proxy ? { server: "per-context" } : undefined, args: LAUNCH_ARGS });
  };
  let sessionNo = 0;

  async function newContext(): Promise<BrowserContext> {
    await ensureBrowser();
    let proxyOpt: { server: string; username?: string; password?: string } | undefined;
    if (proxy) {
      const p = new URL((await proxy.newUrl(`shot_${Date.now().toString(36)}_${sessionNo++}`))!);
      proxyOpt = { server: `${p.protocol}//${p.host}`, username: decodeURIComponent(p.username), password: decodeURIComponent(p.password) };
    }
    return browser.newContext({
      ...(mobile ? MOBILE : { viewport: { width, height }, userAgent: DESKTOP_UA, deviceScaleFactor: scale }),
      colorScheme: input.darkMode ? "dark" : "light",
      ignoreHTTPSErrors: true,
      locale: "en-US",
      proxy: proxyOpt,
    });
  }

  async function shoot(url: string, attempt = 1): Promise<void> {
    const ctx = await newContext();
    // Trackers and video/audio never show in a still image but cost seconds of CPU and download.
    await ctx.route("**/*", (r) => (r.request().resourceType() === "media" || isTracker(r.request().url()) ? r.abort() : r.continue())).catch(() => {});
    const page = await ctx.newPage();
    page.setDefaultTimeout(timeout);
    try {
      // Open the page as soon as its HTML is there, then wait for the chosen state, but not forever:
      // some sites never finish "loading" (live chat, analytics), and they still deserve a picture.
      const nav = await page.goto(url, { waitUntil: waitUntil === "commit" ? "commit" : "domcontentloaded", timeout });
      const status: number | null = nav?.status() ?? null;
      if (waitUntil === "load" || waitUntil === "networkidle") await page.waitForLoadState(waitUntil, { timeout: Math.min(timeout, 15_000) }).catch(() => log.debug(`${url}: no "${waitUntil}" in time, taking the shot anyway`));
      if (css) await page.addStyleTag({ content: css }).catch(() => {});
      if (input.scrollToBottom) {
        await page
          .evaluate(async () => {
            const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
            for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 60; y += step, n++) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 120));
            }
            window.scrollTo(0, 0);
          })
          .catch(() => {});
        await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
      }
      if (delay) await page.waitForTimeout(delay);
      const title = await page.title().catch(() => "");
      if (looksBlocked(title, status)) {
        blocked++;
        await Actor.pushData({ url, finalUrl: page.url(), title, statusCode: status, error: "blocked by a bot check (not charged)", screenshotUrl: null, capturedAt: new Date().toISOString() });
        return;
      }
      if (isPpe && Actor.getChargingManager().calculateMaxEventChargeCountWithinLimit(EVENT) < 1) {
        budgetReached = true;
        return;
      }
      let buf: Buffer;
      let ext: string, contentType: string;
      if (format === "pdf") {
        await page.emulateMedia({ media: "screen" });
        buf = await page.pdf({ printBackground: true, width: `${mobile ? 390 : width}px`, height: fullPage ? undefined : `${mobile ? 844 : height}px`, format: fullPage ? "A4" : undefined });
        ext = "pdf";
        contentType = "application/pdf";
      } else {
        const opts = { type: format, quality: format === "jpeg" ? Math.max(1, Math.min(100, input.jpegQuality ?? 80)) : undefined, animations: "disabled" as const, timeout };
        if (input.selector) {
          const el = page.locator(input.selector).first();
          if (!(await el.count())) throw new Error(`no element matches "${input.selector}"`);
          buf = await el.screenshot(opts);
        } else if (fullPage) {
          // Very long pages (endless feeds) are cut at maxHeight: rendering them whole is slow and the files huge.
          const h = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)).catch(() => 0);
          const vw = page.viewportSize()?.width ?? width;
          buf = h > maxHeight ? await page.screenshot({ ...opts, fullPage: true, clip: { x: 0, y: 0, width: vw, height: maxHeight } }) : await page.screenshot({ ...opts, fullPage: true });
        } else buf = await page.screenshot({ ...opts, fullPage: false });
        ext = format === "jpeg" ? "jpg" : "png";
        contentType = format === "jpeg" ? "image/jpeg" : "image/png";
      }
      const key = recordKey(url, ext, `${format}${fullPage}${mobile}${width}${input.selector ?? ""}`);
      await store.setValue(key, buf, { contentType });
      delivered++;
      const res = await Actor.pushData(
        {
          url,
          finalUrl: page.url(),
          title,
          statusCode: status,
          screenshotUrl: store.getPublicUrl(key),
          key,
          format: ext,
          bytes: buf.length,
          device: mobile ? "mobile" : "desktop",
          viewport: mobile ? MOBILE.viewport : { width, height },
          fullPage: format === "pdf" ? null : !input.selector && fullPage,
          selector: input.selector ?? null,
          capturedAt: new Date().toISOString(),
        },
        EVENT,
      );
      if (res?.eventChargeLimitReached) budgetReached = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message.split("\n")[0] : String(err);
      if (attempt < 2 && !/no element matches/.test(msg)) {
        log.debug(`${url}: ${msg}; trying again on a new IP`);
        await page.close().catch(() => {});
        await ctx.close().catch(() => {});
        return shoot(url, attempt + 1);
      }
      failed++;
      log.warning(`${url}: ${msg}`);
      await Actor.pushData({ url, error: msg, screenshotUrl: null, capturedAt: new Date().toISOString() });
    } finally {
      await page.close().catch(() => {});
      await ctx.close().catch(() => {});
    }
  }

  const queue = [...new Set(urls)];
  await Promise.all(
    Array.from({ length: Math.min(workers, queue.length) }, async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        if (budgetReached || outOfTime()) break;
        await shoot(u);
        if ((delivered + failed + blocked) % 25 === 0) await Actor.setStatusMessage(`${delivered} screenshots taken, ${queue.length} to go.`);
      }
    }),
  );
  await browser.close().catch(() => {});

  const stoppedBecause = budgetReached ? "charging_limit" : timeLimited ? "time_limit" : "completed";
  await Actor.setValue("SUMMARY", { urls: urls.length, screenshots: delivered, failed, blockedByBotCheck: blocked, stoppedBecause, finishedAt: new Date().toISOString() });
  log.info(`Done. ${delivered} screenshots, ${failed} failed, ${blocked} blocked by bot checks (${stoppedBecause}).`);
  if (delivered > 0) log.info(REVIEW_ASK);
  if (!delivered && failed) throw new Error("No page could be captured. Check the URLs.");
  await Actor.exit(delivered > 0 ? `${delivered} screenshots taken. ${REVIEW_ASK}` : "No screenshots taken.");
}
