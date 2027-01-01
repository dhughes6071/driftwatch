/**
 * Is the internet up? Asked before believing a wave of failed lookups or checks.
 *
 * On 25 Dec 2026 the connection was down for about five hours. Discovery took each
 * failed lookup for "not on Shopify" and moved on past ~950,000 domains; enrichment
 * marked 47,918 new stores as errors, not to be retried for three weeks.
 */
import { promises as dns } from "node:dns";
import { log } from "./db.ts";

export type Online = () => Promise<boolean>;

const resolver = new dns.Resolver({ timeout: 3000, tries: 1 });
resolver.setServers(["1.1.1.1", "8.8.8.8", "9.9.9.9", "1.0.0.1"]);

/** Names that always resolve. One answer is enough. */
export const isOnline: Online = async () => {
  for (const host of ["shops.myshopify.com", "google.com"]) {
    try {
      if ((await resolver.resolve4(host)).length) return true;
    } catch {
      // Try the other name.
    }
  }
  return false;
};

/** Small pages made for this question, run by two different companies. One answer is enough. */
const WEB_PAGES = ["https://cp.cloudflare.com/generate_204", "https://www.apple.com/library/test/success.html"];
/** Many stores can fail at once; ask the web at most this often. */
const WEB_UP_FOR_MS = 15_000;
let webUpAt = 0;

/** Names resolve AND web pages load. Checking stores needs both; discovery needs only names. */
export const isWebUp: Online = async () => {
  if (!(await isOnline())) return false;
  if (Date.now() - webUpAt < WEB_UP_FOR_MS) return true;
  for (const url of WEB_PAGES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel();
      if (res.ok) {
        webUpAt = Date.now();
        return true;
      }
    } catch {
      // Try the other page.
    }
  }
  return false;
};

/** Waits for the internet to come back. False when `giveUp` says to stop first. */
export async function waitOnline(online: Online, giveUp: () => boolean, pollMs = 30_000): Promise<boolean> {
  if (await online()) return true;
  log("no internet: pausing until it is back");
  const t0 = Date.now();
  while (!giveUp()) {
    await new Promise((r) => setTimeout(r, pollMs));
    if (await online()) {
      log(`back online after ${Math.round((Date.now() - t0) / 60_000)} min`);
      return true;
    }
  }
  log("still no internet: stopping here");
  return false;
}
