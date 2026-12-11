import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRange, rangeWindow } from "../src/lib/range.js";

describe("range", () => {
  it("parses with default 120", () => {
    assert.equal(parseRange(undefined), "120");
    assert.equal(parseRange("bogus"), "120");
    assert.equal(parseRange("30"), "30");
    assert.equal(parseRange(["all"]), "all");
  });
  it("window ends at IST today; from = to - (N-1)", () => {
    const now = new Date("2026-12-06T19:00:00.000Z"); // 00:30 IST on 7 Dec
    assert.deepEqual(rangeWindow("30", now), { from: "2026-11-08", to: "2026-12-07" });
    assert.deepEqual(rangeWindow("120", now), { from: "2026-08-10", to: "2026-12-07" });
    const all = rangeWindow("all", now);
    assert.equal((Date.parse(all.to) - Date.parse(all.from)) / 86_400_000 + 1, 3660);
  });
});
