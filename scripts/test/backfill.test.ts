import { test } from "node:test";
import assert from "node:assert/strict";
import { decideRecompute, parseArgs } from "../backfill-lib.js";

const V = ["HHS", "STR", "FIN"];
const ok = (a: string[]) => {
  const r = parseArgs(a, V);
  assert.ok(r.ok);
  return r.args;
};

test("defaults to all codes", () => assert.deepEqual(ok([]), { force: false, noRecompute: false, codes: V }));
test("flags and both --codes forms, upper-cased", () => {
  assert.deepEqual(ok(["--force", "--no-recompute", "--codes", "hhs,str"]), { force: true, noRecompute: true, codes: ["HHS", "STR"] });
  assert.deepEqual(ok(["--codes=fin"]).codes, ["FIN"]);
});
test("rejects unknown flag, unknown code, missing value", () => {
  for (const a of [["--code", "HHS"], ["--bogus"], ["--codes", "XYZ"], ["--codes=HHS,XYZ"], ["--codes"], ["--codes="], ["--codes", "--force"]]) {
    assert.equal(parseArgs(a, V).ok, false, a.join(" "));
  }
});

test("decideRecompute", () => {
  assert.deepEqual(decideRecompute({ noRecompute: false, minDay: "2000-01-01", today: "2026-12-06" }), { action: "run", from: "2000-01-01", to: "2026-12-06" });
  assert.equal(decideRecompute({ noRecompute: true, minDay: "2000-01-01", today: "2026-12-06" }).action, "skip");
  const n = decideRecompute({ noRecompute: false, minDay: null, today: "2026-12-06" });
  assert.deepEqual(n, { action: "skip", reason: "no measured data; recompute skipped" });
});
