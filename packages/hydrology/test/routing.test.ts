import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { EacCurve } from "../src/eac.js";
import { routeLevelPool, type RoutingStepInput } from "../src/routing.js";
import { loadHydraulicsParams, spillwayDischarge } from "../src/spillway.js";

const ref = (f: string) => path.resolve(import.meta.dirname, "../../../data/reference", f);
const p = loadHydraulicsParams(JSON.parse(readFileSync(ref("koyna_hydraulics.json"), "utf8")));
const curve = EacCurve.fromCsv(readFileSync(ref("koyna_reservoir_curve.csv"), "utf8"), "consistent");
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);
const six = (a: number) => [a, a, a, a, a, a];
const step = (o: Partial<RoutingStepInput> = {}): RoutingStepInput =>
  ({ inflowCumecs: 0, gateOpeningsM: six(0), fixedReleaseCumecs: 0, evaporationMm: 0, ...o });
const allClosed = (r: { steps: { closureMcm: number }[] }) => r.steps.forEach((s) => assert.ok(Math.abs(s.closureMcm) < 1e-6, `closure ${s.closureMcm}`));

describe("level-pool routing", () => {
  it("steady state holds the level", () => {
    const steps = Array.from({ length: 24 }, () => step({ inflowCumecs: 100, fixedReleaseCumecs: 100 }));
    const r = routeLevelPool(640.0, steps, 1, curve, p);
    assert.equal(r.methodVersion, "hyd-1.0");
    for (const s of r.steps) close(s.levelM, 640.0, 1e-6);
    allClosed(r);
  });

  it("pure fill adds inflow volume", () => {
    const s0 = curve.capacityAt(640.0);
    const r = routeLevelPool(640.0, [step({ inflowCumecs: 1000 })], 24, curve, p);
    close(r.steps[0]!.storageMcm - s0, (1000 * 86400) / 1e6, 1e-6);
    allClosed(r);
  });

  it("evaporation uses end-of-step area", () => {
    const s0 = curve.capacityAt(640.0);
    const r = routeLevelPool(640.0, [step({ evaporationMm: 10 })], 1, curve, p);
    const s = r.steps[0]!;
    close(s0 - s.storageMcm, 10e-3 * curve.areaAt(s.levelM), 1e-6);
    close(s.evaporationMcm, 10e-3 * curve.areaAt(s.levelM), 1e-9);
    allClosed(r);
  });

  it("spill equals rating at end-of-step level", () => {
    const steps = Array.from({ length: 48 }, () => step({ inflowCumecs: 3000, gateOpeningsM: six(9) }));
    const r = routeLevelPool(658.0, steps, 1, curve, p);
    for (const s of r.steps) {
      assert.ok(s.spillCumecs > 0);
      close(s.spillCumecs, spillwayDischarge(s.levelM, six(9), p).dischargeCumecs, 1e-6);
    }
    allClosed(r);
  });

  it("errors", () => {
    const big = Array.from({ length: 48 }, () => step({ inflowCumecs: 20000 }));
    assert.throws(() => routeLevelPool(660.0, big, 1, curve, p), (e: unknown) => e instanceof RangeError && /step \d+/.test(e.message));
    const nan = Array.from({ length: 5 }, (_, i) => step({ inflowCumecs: i === 3 ? NaN : 1 }));
    assert.throws(() => routeLevelPool(640, nan, 1, curve, p), (e: unknown) => e instanceof RangeError && /step 3/.test(e.message));
    assert.throws(() => routeLevelPool(640, [step()], 0, curve, p), RangeError);
    assert.throws(() => routeLevelPool(640, [step()], NaN, curve, p), RangeError);
    assert.throws(() => routeLevelPool(640, [], 1, curve, p), RangeError);
    assert.throws(() => routeLevelPool(curve.maxElevation + 1, [step()], 1, curve, p), RangeError);
    assert.throws(() => routeLevelPool(curve.minElevation - 1, [step()], 1, curve, p), RangeError);
    assert.throws(() => routeLevelPool(640, [step({ gateOpeningsM: [1, 2] })], 1, curve, p), RangeError);
  });
});
