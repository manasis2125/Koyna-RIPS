import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { loadHydraulicsParams } from "../src/spillway.js";
import { powerhouseDraw } from "../src/powerhouse.js";

const jsonPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_hydraulics.json");
const p = loadHydraulicsParams(JSON.parse(readFileSync(jsonPath, "utf8")));
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

describe("powerhouse draw", () => {
  it("converts cumulative MU to MCM", () => {
    const r = powerhouseDraw(0, 3523, p);
    close(r.drawMcm, 3523 / 1.43, 1e-9);
    assert.equal(r.methodVersion, "hyd-1.0");
    assert.equal(r.label, "derived");
  });

  it("no generation gives exactly 0", () => {
    assert.equal(powerhouseDraw(100, 100, p).drawMcm, 0);
  });

  it("rejects a decreasing counter and non-finite input", () => {
    assert.throws(() => powerhouseDraw(100, 99, p), RangeError);
    assert.throws(() => powerhouseDraw(NaN, 99, p), RangeError);
    assert.throws(() => powerhouseDraw(0, Infinity, p), RangeError);
  });
});
