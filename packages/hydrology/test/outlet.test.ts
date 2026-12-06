import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { loadHydraulicsParams } from "../src/spillway.js";
import { outletCapacity } from "../src/outlet.js";

const jsonPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_hydraulics.json");
const p = loadHydraulicsParams(JSON.parse(readFileSync(jsonPath, "utf8")));
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

describe("river outlet capacity", () => {
  it("matches the closed-conduit pressure-flow formula at 657.9 m", () => {
    const D = 7.6, g = 9.81, n = 0.014;
    const A = Math.PI * D * D / 4, R = D / 4;
    const f = 8 * g * n * n / R ** (1 / 3);
    const z = 595.9 + D / 2;
    const expected = A * Math.sqrt(2 * g * (657.9 - z) / (0.5 + f * 97.66 / D + 1));
    const r = outletCapacity(657.9, p);
    close(r.dischargeCumecs, expected, 1e-9);
    assert.ok(r.dischargeCumecs > 1000 && r.dischargeCumecs < 1400, `${r.dischargeCumecs}`);
    assert.equal(r.methodVersion, "hyd-1.0");
    assert.equal(r.label, "derived");
  });

  it("is monotonic in level", () => {
    let prev = -Infinity;
    for (let lvl = 608.5; lvl <= 664.484; lvl += 0.5) {
      const q = outletCapacity(lvl, p).dischargeCumecs;
      assert.ok(q >= prev);
      prev = q;
    }
    assert.ok(outletCapacity(664.484, p).dischargeCumecs > outletCapacity(608.5, p).dischargeCumecs);
  });

  it("rejects levels outside 608.5-664.484 and non-finite", () => {
    assert.throws(() => outletCapacity(608.4, p), RangeError);
    assert.throws(() => outletCapacity(664.5, p), RangeError);
    assert.throws(() => outletCapacity(NaN, p), RangeError);
    assert.throws(() => outletCapacity(Infinity, p), RangeError);
  });
});
