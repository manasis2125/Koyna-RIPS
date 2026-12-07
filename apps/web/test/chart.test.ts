import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPanel, denseSeries, isolatedIndices, linePath, niceTicks } from "../src/lib/chart.js";

const x = (i: number) => i * 10;
const y = (v: number) => 100 - v;

describe("chart", () => {
  it("chart breaks line at null", () => {
    const d = linePath([1, null, 3], x, y);
    assert.equal(d.match(/M/g)?.length, 2);
    assert.equal(d, "M0,99 M20,97");
  });
  it("never draws a zero or bridges a gap", () => {
    const d = linePath([5, 6, null, null, 8, 9], x, y);
    assert.equal(d, "M0,95 L10,94 M40,92 L50,91");
    assert.equal(linePath([null, null], x, y), "");
  });
  it("finds isolated points so single readings stay visible", () => {
    assert.deepEqual(isolatedIndices([1, null, 3, 4, null, 6]), [0, 5]);
  });
  it("fills missing days with null instead of interpolating", () => {
    const s = denseSeries([{ day: "2026-12-01" }, { day: "2026-12-03" }], "2026-12-01", "2026-12-03");
    assert.deepEqual(s.map((r) => r.day), ["2026-12-01", "2026-12-02", "2026-12-03"]);
    assert.equal(s[1]!.row, null);
  });
  it("nice ticks cover the extent", () => {
    const t = niceTicks(657.29, 657.41, 4);
    assert.ok(t[0]! <= 657.29 && t.at(-1)! >= 657.41);
  });
});

describe("tick labels", () => {
  it("every label parses back to its tick value", () => {
    for (const [lo, hi] of [[0, 9], [-8, 3], [657.1, 657.9], [0, 4000], [657.29, 657.41], [-7.3, 21.5]] as const) {
      const panel = buildPanel([lo, hi], 0)!;
      for (const t of panel.ticks) assert.equal(Number(t.label), t.value, `${lo}–${hi}: ${t.label} vs ${t.value}`);
    }
  });
});
