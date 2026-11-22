import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EacCurve } from "../src/eac.js";
import { compareSeries } from "../src/metrics.js";
import { qcDaily } from "../src/qc.js";
import type { DailyRow } from "../src/types.js";

// Prism curve 622–660 m, 100 MCM/m
const eac = new EacCurve(Array.from({ length: 39 }, (_, i) => ({ elevation: 622 + i, capacity: 300 + 100 * i, area: 100 })), "prism");
const row = (date: string, levelM: number | null, extra: Partial<DailyRow> = {}): DailyRow =>
  ({ date, levelM, storageMcm: null, inflowCumecs: null, outflowCumecs: null, rainMm: null, ...extra });

describe("qcDaily", () => {
  it("removes implausible typos but keeps real levels beyond the EAC table (flagged)", () => {
    const { rows, issues } = qcDaily([row("2026-06-14", 621.9), row("2026-08-16", 200.438)], eac);
    assert.equal(rows[0]!.levelM, 621.9);
    assert.equal(rows[1]!.levelM, null);
    assert.deepEqual(issues.map((i) => [i.reason, i.removed]), [["level_beyond_eac", false], ["level_implausible", true]]);
  });

  it("removes an isolated spike between agreeing neighbours", () => {
    const { rows, issues } = qcDaily([row("2026-10-10", 656.6), row("2026-10-11", 626.641), row("2026-10-12", 656.565)], eac);
    assert.equal(rows[1]!.levelM, null);
    assert.equal(issues[0]!.reason, "level_spike");
  });

  it("keeps a genuine fast monsoon rise (neighbours disagree)", () => {
    const { rows } = qcDaily([row("2017-07-19", 644.0), row("2017-07-20", 645.6), row("2017-07-21", 647.3)], eac);
    assert.deepEqual(rows.map((r) => r.levelM), [644.0, 645.6, 647.3]);
  });

  it("does not run the spike test across date gaps", () => {
    const { rows } = qcDaily([row("2026-10-01", 650), row("2026-10-05", 640), row("2026-10-09", 650)], eac);
    assert.equal(rows[1]!.levelM, 640);
  });

  it("removes storage that disagrees with the EAC and treats zero inflow as missing", () => {
    const { rows } = qcDaily([
      row("2026-06-14", 640, { storageMcm: 640, inflowCumecs: 0 }),
      row("2026-06-15", 640, { storageMcm: 2101, inflowCumecs: 12 }),
    ], eac);
    assert.equal(rows[0]!.storageMcm, null);
    assert.equal(rows[0]!.inflowCumecs, null);
    assert.equal(rows[1]!.storageMcm, 2101);
    assert.equal(rows[1]!.inflowCumecs, 12);
  });

  it("does not modify the input rows", () => {
    const input = [row("2026-08-16", 200.438)];
    qcDaily(input, eac);
    assert.equal(input[0]!.levelM, 200.438);
  });
});

describe("compareSeries", () => {
  it("gives NSE = KGE = 1 for a perfect match", () => {
    const m = compareSeries([1, 5, 9, 3].map((v) => ({ sim: v, obs: v })));
    assert.equal(m.nse, 1);
    assert.equal(m.kge, 1);
    assert.equal(m.volumeRatio, 1);
  });

  it("gives NSE = 0 when simulating the observed mean", () => {
    const obs = [2, 4, 6, 8];
    assert.equal(compareSeries(obs.map((o) => ({ sim: 5, obs: o }))).nse, 0);
  });

  it("reports bias and volume ratio", () => {
    const m = compareSeries([{ sim: 12, obs: 10 }, { sim: 22, obs: 20 }]);
    assert.equal(m.bias, 2);
    assert.ok(Math.abs(m.volumeRatio - 34 / 30) < 1e-12);
  });
});
