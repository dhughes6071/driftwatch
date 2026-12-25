/**
 * Splits rows by what the customer actually got, so nobody pays the details price
 * for details that never came (found 23 Dec 2026: failed rows were charged in full).
 * `full`: details arrived. `basic`: details failed, but the list row itself is useful,
 * charged as a plain row. `free`: details failed and there is nothing else on the row.
 */
export function splitByDetails<T extends Record<string, unknown>>(rows: T[], useful: (row: T) => boolean = () => true) {
  const failed = rows.filter((r) => r.detailsError);
  return { full: rows.filter((r) => !r.detailsError), basic: failed.filter(useful), free: failed.filter((r) => !useful(r)) };
}
