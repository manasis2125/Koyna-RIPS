import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { freeFlowCoefficient, loadHydraulicsParams, spillwayDischarge } from "../src/spillway.js";

const jsonPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_hydraulics.json");
const p = loadHydraulicsParams(JSON.parse(readFileSync(jsonPath, "utf8")));
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const CREST = 650.3;
const six = (a: number) => [a, a, a, a, a, a];

describe("spillway rating", () => {
  it("free-flow coefficient reproduces the design point", () => {
    close(freeFlowCoefficient(p), 5500 / (75 * 11.037 ** 1.5), 1e-12);
    close(freeFlowCoefficient(p), 2.0, 0.01);
  });

  it("design point gives design discharge, all gates free", () => {
    const r = spillwayDischarge(CREST + 11.037, six(9), p);
    close(r.dischargeCumecs, 5500, 1e-9);
    assert.ok(r.perGate.every((g) => g.regime === "free"));
    assert.equal(r.methodVersion, "hyd-1.0");
  });

  it("is exactly 0 at or below the crest", () => {
    for (const lvl of [650.0, CREST]) {
      const r = spillwayDischarge(lvl, six(9), p);
      assert.equal(r.dischargeCumecs, 0);
      assert.ok(!Number.isNaN(r.dischargeCumecs));
    }
  });

  it("all closed gives 0 with closed regimes", () => {
    const r = spillwayDischarge(657.9, six(0), p);
    assert.equal(r.dischargeCumecs, 0);
    assert.ok(r.perGate.every((g) => g.regime === "closed"));
  });

  it("partial opening behaves as an orifice", () => {
    const r = spillwayDischarge(657.9, [2, 0, 0, 0, 0, 0], p);
    close(r.dischargeCumecs, 0.7 * 12.5 * 2.0 * Math.sqrt(2 * 9.81 * (7.6 - 1.0)), 1e-9);
    assert.equal(r.perGate[0]!.regime, "orifice");
  });

  it("opening >= H is free flow", () => {
    const r = spillwayDischarge(652.3, [3, 0, 0, 0, 0, 0], p);
    close(r.dischargeCumecs, freeFlowCoefficient(p) * 12.5 * 2.0 ** 1.5, 1e-9);
    assert.equal(r.perGate[0]!.regime, "free");
  });

  it("is continuous and non-decreasing in opening", () => {
    const free = spillwayDischarge(CREST + 5, [9, 0, 0, 0, 0, 0], p).dischargeCumecs;
    let prev = 0;
    for (let i = 0; i <= 900; i++) {
      const a = i / 100;
      const q = spillwayDischarge(CREST + 5, [a, 0, 0, 0, 0, 0], p).dischargeCumecs;
      assert.ok(q >= prev - 1e-12, `non-monotonic at a=${a}`);
      assert.ok(q <= free + 1e-9, `exceeds free flow at a=${a}`);
      prev = q;
    }
  });

  it("is non-decreasing in level", () => {
    let prev = 0;
    for (let lvl = CREST; lvl <= 664.484 + 1e-9; lvl += 0.05) {
      const q = spillwayDischarge(Math.min(lvl, 664.484), six(4), p).dischargeCumecs;
      assert.ok(q >= prev - 1e-12, `non-monotonic at ${lvl}`);
      prev = q;
    }
  });

  it("rejects bad input", () => {
    assert.throws(() => spillwayDischarge(657.9, [9, 9, 9, 9, 9], p), RangeError);
    assert.throws(() => spillwayDischarge(657.9, [9, 9, 9, 9, 9, 9, 9], p), RangeError);
    assert.throws(() => spillwayDischarge(657.9, [-0.1, 0, 0, 0, 0, 0], p), RangeError);
    assert.throws(() => spillwayDischarge(657.9, [9.01, 0, 0, 0, 0, 0], p), RangeError);
    assert.throws(() => spillwayDischarge(664.5, six(9), p), RangeError);
    assert.throws(() => spillwayDischarge(NaN, six(9), p), RangeError);
  });

  it("loadHydraulicsParams rejects non-finite fields", () => {
    const bad = JSON.parse(readFileSync(jsonPath, "utf8"));
    bad.spillway.crestM = "x";
    assert.throws(() => loadHydraulicsParams(bad));
  });

  it("documented convention: opening = gate height is free flow, an upward step at a = 9 m at high head", () => {
    const q = (lvl: number, a: number) => spillwayDischarge(lvl, [a, 0, 0, 0, 0, 0], p).dischargeCumecs;
    assert.ok(q(664.4, 9.0) > q(664.4, 8.999), "expected the documented step at 664.4 m");
    const lo = q(659.0, 8.999), hi = q(659.0, 9.0);
    assert.ok(Math.abs(hi - lo) / hi < 1e-6, `unexpected step at 659.0 m: ${lo} vs ${hi}`);
  });

  it("labels results derived and unvalidated", () => {
    const r = spillwayDischarge(657.9, six(4), p);
    assert.equal(r.label, "derived");
    assert.equal(r.validated, false);
  });

  it("loadHydraulicsParams rejects physically invalid values", () => {
    const mut = (f: (b: any) => void) => {
      const b = JSON.parse(readFileSync(jsonPath, "utf8"));
      f(b);
      return () => loadHydraulicsParams(b);
    };
    assert.throws(mut((b) => { b.spillway.gates = 0; }), /spillway\.gates.*0/);
    assert.throws(mut((b) => { b.spillway.gates = 2.5; }), /spillway\.gates.*2\.5/);
    assert.throws(mut((b) => { b.powerhouse.muPerMcm = 0; }), /powerhouse\.muPerMcm.*0/);
    assert.throws(mut((b) => { b.spillway.designHeadM = -1; }), /spillway\.designHeadM.*-1/);
    assert.throws(mut((b) => { b.spillway.crestM = 665; }), /crestM.*topOfBundM/);
    assert.throws(mut((b) => { b.outlet.inletM = 660; }), /inletM.*topOfBundM/);
    assert.throws(mut((b) => { b.reservoirCurve.deadStorageBelowM = 700; }), /deadStorageBelowM/);
    assert.throws(mut((b) => { b.outlet.entranceK = -0.1; }), /entranceK/);
    assert.doesNotThrow(mut((b) => { b.outlet.entranceK = 0; }));
  });
});
