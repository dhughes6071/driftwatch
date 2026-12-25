/**
 * Restart guard (copied into every Actor).
 *
 * Apify sometimes moves a running Actor to another server ("migration"); the
 * Actor then starts again from the top but keeps the same dataset. Without a
 * guard it would push and charge the rows it already delivered a second time.
 *
 * restartGuard() wraps Actor.pushData: on the first push it checks whether the
 * default dataset already holds rows (only true after such a restart, or a
 * resurrected run). If so, rows whose key is already there are dropped before
 * they are pushed, so they are neither stored nor charged twice. Fresh runs
 * pay one dataset-info call and nothing else.
 */
import { Actor, log } from "apify";

type Row = Record<string, unknown>;
type KeyFn = (row: Row) => string | null;

/** Input-derived context, deterministic across restarts, that tells apart the same item found by two searches. */
const CONTEXT = ["searchQuery", "searchTerm", "query", "matchedSearch", "country", "chart", "category", "location"];
const VOLATILE = new Set(["scrapedAt", "fetchedAt", "crawledAt", "checkedAt", "collectedAt"]);

export function fieldsKey(fields: string[]): KeyFn {
  const all = [...fields, ...CONTEXT.filter((c) => !fields.includes(c))];
  return (r) => {
    if (!fields.some((f) => r[f] != null && r[f] !== "")) return null;
    return JSON.stringify(all.map((f) => r[f] ?? null));
  };
}

export function jsonKey(r: Row): string {
  const o: Row = {};
  for (const k of Object.keys(r).sort()) if (!VOLATILE.has(k)) o[k] = r[k];
  return JSON.stringify(o);
}

/** `fields`: what makes a row unique within one run (the item's id, its row type, …). "json": the whole row minus timestamps. */
export function restartGuard(key: string[] | "json" | KeyFn): void {
  const keyOf: KeyFn = key === "json" ? jsonKey : Array.isArray(key) ? fieldsKey(key) : key;
  const fields = Array.isArray(key) ? [...key, ...CONTEXT] : undefined;
  const orig = Actor.pushData.bind(Actor) as (data: unknown, event?: string) => Promise<unknown>;
  let prior: Promise<Set<string> | null> | null = null;

  async function load(): Promise<Set<string> | null> {
    try {
      const ds = await Actor.openDataset();
      const n = (await ds.getInfo())?.itemCount ?? 0;
      if (!n) return null;
      const seen = new Set<string>();
      for (let offset = 0; offset < n; offset += 10_000) {
        const { items } = await ds.getData({ offset, limit: 10_000, ...(fields ? { fields } : {}) });
        for (const it of items) {
          const k = keyOf(it as Row);
          if (k) seen.add(k);
        }
      }
      log.info(`This run was restarted by Apify: ${n} rows delivered before the restart are kept and will not be pushed or charged again.`);
      return seen;
    } catch (err) {
      log.warning(`Could not check for rows from before a restart: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }

  (Actor as unknown as { pushData: typeof orig }).pushData = async (data: unknown, event?: string) => {
    prior ??= load();
    const seen = await prior;
    if (seen?.size) {
      const rows = (Array.isArray(data) ? data : [data]) as Row[];
      const fresh = rows.filter((r) => {
        const k = keyOf(r);
        return !k || !seen.has(k);
      });
      if (fresh.length < rows.length) {
        if (!fresh.length) return event ? { eventChargeLimitReached: false, chargedCount: 0, chargeableWithinLimit: {} } : undefined;
        data = fresh;
      }
    }
    return orig(data, event);
  };
}
