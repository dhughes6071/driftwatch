#!/bin/zsh
# Daily Shopify store refresh: discover more stores, check the stores that are
# due, then publish to Apify. Run by launchd at 10:00 (com.x402.shopify-stores.plist),
# finishing by about 02:00, well clear of the 03:30 career-jobs crawl. Safe to run by hand too.
set -u
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"
mkdir -p data/logs
LOG="data/logs/shopify-stores-$(date +%Y-%m-%d).log"

LOCK="data/shopify-stores.lock"
NODE="$(command -v node || echo /opt/homebrew/bin/node)"
notify() {
  echo "$(date '+%Y-%m-%d %H:%M') ALERT: shopify run: $1 (see $LOG)" >> data/logs/alerts.log
  osascript -e "display notification \"Shopify run: $1. See $LOG\" with title \"Shopify store index needs attention\" sound name \"Basso\"" 2>/dev/null
}

# One run at a time. The lock records who holds it, because a restart kills a
# run before it can clean up: on 1 Nov 2026 a leftover lock made the next three
# daily runs skip without telling anyone. A lock whose owner is gone is ignored,
# and a real overlap is abnormal, so it alerts.
if ! mkdir "$LOCK" 2>/dev/null; then
  HOLDER="$(cat "$LOCK/pid" 2>/dev/null)"
  if [[ -n "$HOLDER" ]] && ps -p "$HOLDER" -o command= 2>/dev/null | grep -q "run-daily.sh"; then
    echo "$(date) previous run (pid $HOLDER) still in progress; skipping" >> "$LOG"
    notify "skipped because the previous run (pid $HOLDER) is still going"
    exit 0
  fi
  echo "$(date) removing a stale lock left by a run that no longer exists (pid ${HOLDER:-unknown})" >> "$LOG"
  rm -rf "$LOCK"
  mkdir "$LOCK" || { notify "could not take the lock"; exit 1; }
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

S=actors/shopify-stores/crawler

{
  echo "=== $(date) discover (tranco, refreshed list)"
  curl -sfL -m 300 -o data/lists/tranco-top-1m.zip "https://tranco-list.eu/top-1m.csv.zip" && unzip -o -q data/lists/tranco-top-1m.zip -d data/lists && mv -f data/lists/top-1m.csv data/lists/tranco-top-1m.csv
  # Tranco is re-read weekly (Mondays); its finished pass restarts from the top.
  if [ "$(date +%u)" = "1" ]; then "$NODE" --experimental-strip-types $S/discover.ts --tranco data/lists/tranco-top-1m.csv --hours 1; fi
  # Discovery is DNS only (it never touches Shopify), so it runs alongside enrichment.
  CC="$(ls -t data/lists/cc-*-domain-vertices.txt.gz 2>/dev/null | head -1)"
  # Keep the previous list too: its domains were already checked, so they are skipped.
  PREV="$(ls -t data/lists/cc-*-domain-vertices.txt.gz 2>/dev/null | sed -n 2p)"
  if [ -n "$CC" ]; then
    echo "=== $(date) discover ($CC, up to 15 h, in the background)"
    "$NODE" --experimental-strip-types $S/discover.ts --cc "$CC" ${PREV:+--skip} ${PREV:+"$PREV"} --hours 15 &
    DISCOVER_PID=$!
  fi
  # 10:00 + 16 h = 02:00, clear of the 03:30 career-jobs crawl. 6 requests/s:
  # 8/s held on most days from 14 Oct 2026, but Shopify refused it hard enough to
  # stop the run on 29 and 30 Oct, so the pace was lowered on 1 Nov.
  echo "=== $(date) enrich (up to 16 h)"
  # --follow: keep checking stores as discovery finds them, for the whole window.
  if [ -n "${DISCOVER_PID:-}" ]; then FOLLOW=--follow; else FOLLOW=; fi
  "$NODE" --experimental-strip-types $S/enrich.ts --hours 16 --rps 6 $FOLLOW
  rc=$?
  if [ $rc -eq 3 ]; then notify "Shopify refused too many requests; enrichment stopped early"; elif [ $rc -ne 0 ]; then notify "enrichment failed"; fi
  if [ -n "${DISCOVER_PID:-}" ]; then wait $DISCOVER_PID || notify "discovery failed"; fi
  echo "=== $(date) publish"
  "$NODE" --experimental-strip-types $S/publish.ts || { echo "PUBLISH FAILED"; notify "publishing failed"; exit 1; }
  echo "=== $(date) done"
} >> "$LOG" 2>&1

find data/logs -name 'shopify-stores-*.log' -mtime +14 -delete
