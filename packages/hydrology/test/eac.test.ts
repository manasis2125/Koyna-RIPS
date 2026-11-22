import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { EacCurve, buildReservoirCurves } from "../src/eac.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const koyna = EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC");
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

describe("EacCurve (official Koyna table)", () => {
  it("loads the full table", () => {
    assert.equal(koyna.rows.length, 738);
    assert.equal(koyna.minElevation, 622.55);
    assert.equal(koyna.maxElevation, 659.4);
  });

  it("returns exact table values at table levels", () => {
    close(koyna.capacityAt(657.9), 2650.883, 1e-9);
    close(koyna.areaAt(657.9), 106.748, 1e-9);
  });

  it("interpolates linearly between rows", () => {
    // midway between 640.00 (1088.689) and 640.05 (1091.919)
    close(koyna.capacityAt(640.025), (1088.689 + 1091.919) / 2, 1e-9);
  });

  it("inverse lookup round-trips", () => {
    for (const h of [623.13, 640.5, 655.37, 659.4]) close(koyna.elevationAt(koyna.capacityAt(h)), h, 1e-9);
  });

  it("throws RangeError outside the curve", () => {
    assert.throws(() => koyna.capacityAt(620), RangeError);
    assert.throws(() => koyna.capacityAt(660), RangeError);
  });

  it("rejects a non-monotonic table", () => {
    assert.throws(() => new EacCurve([
      { elevation: 1, capacity: 10, area: 1 },
      { elevation: 2, capacity: 9, area: 1 },
    ], "bad"));
  });
});

describe("mass-consistent reservoir curve (data/reference/koyna_reservoir_curve.csv)", () => {
  const curve = EacCurve.fromCsv(readFileSync(path.resolve(import.meta.dirname, "../../../data/reference/koyna_reservoir_curve.csv"), "utf8"), "curve");
  const salient = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../../data/reference/koyna_salient_features.json"), "utf8"));
  const rel = (got: number, want: number) => Math.abs(got - want) / want;

  it("covers riverbed to top of bund, including June draw-down levels", () => {
    assert.ok(curve.minElevation <= salient.levels_m.lowest_riverbed + 0.01);
    assert.ok(curve.maxElevation >= salient.levels_m.top_of_bund - 0.05);
    assert.ok(curve.inRange(618.39)); // lowest CWC reading 2016–2026
  });

  it("is mass-consistent: dV/dh equals the area everywhere", () => {
    const rows = curve.rows;
    for (let i = 1; i < rows.length - 1; i++) {
      const slope = (rows[i + 1]!.capacity - rows[i - 1]!.capacity) / (rows[i + 1]!.elevation - rows[i - 1]!.elevation);
      assert.ok(Math.abs(slope - rows[i]!.area) < 0.05, `at ${rows[i]!.elevation}: dV/dh ${slope} vs A ${rows[i]!.area}`);
    }
  });

  it("matches the salient features", () => {
    const frl = salient.levels_m.frl_design;
    close(curve.capacityAt(salient.levels_m.mddl), 0, 1e-6);                                   // live storage is 0 at MDDL
    assert.ok(rel(curve.capacityAt(frl), salient.storage.live_mcm) < 0.01);                     // live 2652.4 MCM
    assert.ok(rel(curve.areaAt(frl), salient.storage.water_spread_at_frl_km2) < 0.05);          // water spread 115.35 km²
    assert.ok(rel(curve.capacityAt(frl) - curve.capacityAt(salient.levels_m.spillway_crest),
      salient.storage.spillway_crest_to_gate_top_mcm) < 0.02);                                  // crest → FRL 725 MCM
    close(curve.capacityAt(salient.levels_m.lowest_riverbed), -salient.storage.dead_mcm, 0.5); // dead storage 145 MCM
  });

  it("stays within 1% of the official capacity table", () => {
    const { consistentMaxDeviationMcm } = buildReservoirCurves(koyna, curve);
    assert.ok(consistentMaxDeviationMcm < 25, `max deviation ${consistentMaxDeviationMcm} MCM`);
  });
});

describe("area-consistent curve (fallback from the official area column)", () => {
  const curves = buildReservoirCurves(koyna);

  it("has slope dV/dh equal to the tabulated area", () => {
    const rows = curves.consistent.rows;
    for (let i = 1; i < rows.length; i++) {
      const slope = (rows[i]!.capacity - rows[i - 1]!.capacity) / (rows[i]!.elevation - rows[i - 1]!.elevation);
      close(slope, (rows[i]!.area + rows[i - 1]!.area) / 2, 1e-6);
    }
  });

  it("stays within the documented deviation from official storage", () => {
    // QC found the official capacity wiggles ±~36 MCM (≈1.3 TMC) around any smooth curve.
    assert.ok(curves.consistentMaxDeviationMcm < 40, `deviation ${curves.consistentMaxDeviationMcm}`);
  });
});
