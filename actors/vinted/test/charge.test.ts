import { test } from "node:test";
import assert from "node:assert/strict";
import { splitByDetails } from "../src/charge.ts";

test("rows without their details are never charged the details price", () => {
  const rows = [
    { id: 1, title: "a", detailsError: null },
    { id: 2, title: "b", detailsError: "bot check" },
    { id: 3, title: null, detailsError: "bot check" },
    { id: 4, title: "d" },
  ];
  const ids = (x: { id: number }[]) => x.map((r) => r.id);
  const s = splitByDetails(rows, (r) => !!r.title);
  assert.deepEqual([ids(s.full), ids(s.basic), ids(s.free)], [[1, 4], [2], [3]]);
  const all = splitByDetails(rows);
  assert.deepEqual([ids(all.full), ids(all.basic), ids(all.free)], [[1, 4], [2, 3], []]);
});
