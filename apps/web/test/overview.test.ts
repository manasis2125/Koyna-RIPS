import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { num, signed, vol } from "../src/lib/format.js";
import { levelFreshness } from "../src/lib/freshness.js";
import { damGeometry, getCurve, getHydraulicsParams, getOfficialEac, getReference } from "../src/lib/koyna.js";
import { buildOverview, seasonStart, storageAt, summarize, windowPoints } from "../src/lib/overview.js";
import { rows } from "./fixtures.js";

const ref = getReference()!, curve = getCurve()!, eac = getOfficialEac()!;

describe("overview data", () => {
  it("keeps negative derived inflow and leaves missing days as gaps", () => {
    const o = buildOverview([rows[0]!, rows[2]!], ref, curve, eac);
    assert.deepEqual(o.points.map((p) => p.date), ["2026-12-03", "2026-12-04", "2026-12-05"]);
    assert.equal(o.points[1]!.level, null);
    assert.equal(o.points[2]!.backcalc, -7.3);
    assert.equal(o.latest!.levelChangeM, null); // no reading the day before
  });

  it("storage is derived from the level when CWC sends none, and labelled so", () => {
    const o = buildOverview([{ ...rows[2]!, storage_mcm: null }], ref, curve, eac);
    assert.equal(o.latest!.storageProvenance, "derived");
    assert.equal(o.latest!.storageMcm, storageAt(curve, 657.29));
    const near = Math.round(storageAt(curve, 657.29)!);
    assert.equal(buildOverview([{ ...rows[2]!, storage_mcm: near }], ref, curve, eac).latest!.storageProvenance, "measured");
    // CWC storage that contradicts the level fails QC; the derived value replaces it and says so
    assert.equal(buildOverview([{ ...rows[2]!, storage_mcm: near + 140 }], ref, curve, eac).latest!.storageProvenance, "derived");
  });

  it("full means live storage at the operational FRL", () => {
    const at = (level_m: number) => buildOverview([{ ...rows[2]!, level_m, storage_mcm: null }], ref, curve, eac).latest!;
    assert.ok(Math.abs(at(ref.levels.frl).pctLive! - 100) < 1e-9);
    // the curve is on the live datum: at the design FRL (657.90 m) it gives the published live storage within 1%
    assert.ok(Math.abs(at(657.9).storageMcm! / ref.storage.liveMcm - 1) < 0.01);
  });

  it("never extrapolates storage outside the curve", () => {
    assert.equal(storageAt(curve, 500), null);
    assert.equal(storageAt(curve, 700), null);
    assert.equal(storageAt(curve, curve[0]!.levelM), curve[0]!.storageMcm);
  });

  it("summary uses storage at both ends and ignores flagged values for peaks", () => {
    const o = buildOverview([rows[0]!, { ...rows[2]!, inflow_derived_cumecs: 12070 }], ref, curve, eac);
    const s = summarize(o.points);
    assert.equal(s.peakInflow!.value, 21.5);
    assert.ok(Math.abs(s.storageChangeMcm! - (storageAt(curve, 657.29)! - storageAt(curve, 657.41)!)) < 1e-9);
    assert.equal(summarize([]).storageChangeMcm, null);
  });

  it("season starts on 1 June", () => {
    assert.equal(seasonStart("2026-12-13"), "2026-06-01");
    assert.equal(seasonStart("2026-05-31"), "2025-06-01");
    const o = buildOverview(rows, ref, curve, eac);
    assert.equal(windowPoints(o.points, "season", "2026-12-05").length, 3);
    assert.equal(windowPoints(o.points, "2019-flood", "2026-12-05").length, 0);
  });

  it("dam geometry comes from the reference files", () => {
    const g = damGeometry(ref, getHydraulicsParams()!);
    assert.equal(g.frl, ref.levels.frl);
    assert.equal(g.gates, getHydraulicsParams()!.spillway.gates);
  });

  it("freshness follows the level day", () => {
    assert.equal(levelFreshness("2026-12-19", new Date("2026-12-19T06:00:00Z")).state, "green");
    assert.equal(levelFreshness("2026-12-13", new Date("2026-12-19T06:00:00Z")).state, "red");
    assert.equal(levelFreshness(null, new Date()).state, "red");
  });

  it("formats signs without hiding negatives", () => {
    assert.equal(num(-69.36, 1), "−69.4");
    assert.equal(num(-0.01, 1), "0.0");
    assert.equal(num(null), "—");
    assert.equal(signed(1.2, 1), "+1.2");
    assert.equal(vol(2831.6846592, "TMC"), "100.00 TMC");
  });
});
