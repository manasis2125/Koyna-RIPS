import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dailyFromCsv, dailyToCsv, mergeDaily, toDailyRows, type DailyRow } from "../src/ffs/daily.js";
import { buildUrl, normaliseRecords, type FfsRecord } from "../src/ffs/client.js";

const raw = (dataTime: string, datatypeCode: string, dataValue: number | null, dataValidatedValue: number | null = null) => ({
  "@class": "com.eptisa.dto.NewEntryDataDto",
  id: { dataTime, datatypeCode, stationCode: "032-UKDPUNE" },
  dataValue, dataValidatedValue, userId: null, dataReceptionDate: null,
  clientIpAddress: "203.0.113.7, 100.64.0.1",
});

describe("normaliseRecords", () => {
  it("keeps only time/code/value and drops the operator IP address", () => {
    const [r] = normaliseRecords([raw("2026-11-22T08:00:00", "HHS", 654.43)]);
    assert.deepEqual(r, { time: "2026-11-22T08:00:00", code: "HHS", value: 654.43 });
    assert.ok(!JSON.stringify(r).includes("203.0.113.7"));
  });

  it("prefers the validated value and skips nulls", () => {
    const out = normaliseRecords([raw("2026-11-22T08:00:00", "FIN", 10, 12), raw("2026-11-23T08:00:00", "FIN", null)]);
    assert.deepEqual(out.map((r) => r.value), [12]);
  });

  it("rejects a non-array payload", () => {
    assert.throws(() => normaliseRecords({ error: "x" }));
  });
});

describe("buildUrl", () => {
  it("filters by station, type and date", () => {
    const spec = decodeURIComponent(buildUrl("032-UKDPUNE", "HHS", "2026-11-01T00:00:00").split("specification=")[1]!);
    for (const s of ['"value":"032-UKDPUNE"', '"value":"HHS"', '"operator":"gte"', '"value":"2026-11-01T00:00:00"']) {
      assert.ok(spec.includes(s), `${s} missing from ${spec}`);
    }
  });
});

describe("toDailyRows", () => {
  const rec = (time: string, code: string, value: number): FfsRecord => ({ time, code, value });

  it("builds one row per date, picking the reading nearest the nominal time", () => {
    const rows = toDailyRows([
      rec("2017-07-02T11:00:00", "HHS", 632.841),
      rec("2017-07-02T08:00:00", "HHS", 632.5),
      rec("2017-07-02T08:00:01", "FIN", 527),
      rec("2017-07-02T08:30:01", "MPS", 94),
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.levelM, 632.5);
    assert.equal(rows[0]!.inflowCumecs, 527);
    assert.equal(rows[0]!.rainMm, 94);
    assert.equal(rows[0]!.outflowCumecs, null);
  });

  it("uses FOL in preference to the legacy FOU outflow code", () => {
    const rows = toDailyRows([rec("2018-08-27T08:00:01", "FOU", 5), rec("2018-08-27T08:00:01", "FOL", 7)]);
    assert.equal(rows[0]!.outflowCumecs, 7);
  });
});

describe("daily CSV + merge", () => {
  const row = (date: string, levelM: number | null, inflowCumecs: number | null = null): DailyRow =>
    ({ date, levelM, storageMcm: null, inflowCumecs, outflowCumecs: null, rainMm: null });

  it("round-trips through CSV, nulls included", () => {
    const rows = [row("2026-11-21", 654.482, 0), row("2026-11-22", null)];
    assert.deepEqual(dailyFromCsv(dailyToCsv(rows)), rows);
  });

  it("merges newer non-null values over older rows", () => {
    const merged = mergeDaily([row("2026-11-21", 654.4, 5), row("2026-11-22", 654.5)], [row("2026-11-22", 654.43), row("2026-11-23", 654.4)]);
    assert.deepEqual(merged.map((r) => [r.date, r.levelM, r.inflowCumecs]),
      [["2026-11-21", 654.4, 5], ["2026-11-22", 654.43, null], ["2026-11-23", 654.4, null]]);
  });
});
