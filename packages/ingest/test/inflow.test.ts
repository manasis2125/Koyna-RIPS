import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { backCalculateInflow, buildReservoirCurves, EacCurve, type DailyRow } from "@koyna/hydrology";
import { computeInflow, ingestFfs, recomputeInflow, METHOD_VERSION, type Db } from "../src/index.js";

const ref = path.resolve(import.meta.dirname, "../../../data/reference");
const curves = buildReservoirCurves(
  EacCurve.fromCsv(readFileSync(path.join(ref, "koyna_eac.csv"), "utf8"), "Koyna EAC"),
  EacCurve.fromCsv(readFileSync(path.join(ref, "koyna_reservoir_curve.csv"), "utf8"), "Koyna reservoir curve (mass-consistent)"),
);

const row = (date: string, levelM: number | null, outflowCumecs: number | null): DailyRow =>
  ({ date, levelM, storageMcm: null, inflowCumecs: null, outflowCumecs, rainMm: null });
const day = (i: number) => `2025-08-${String(i + 1).padStart(2, "0")}`;
const week = (): DailyRow[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => row(day(i), 640 + i * 0.3, 100 + i));

test("matches backCalculateInflow on a clean week", () => {
  const rows = week();
  const got = computeInflow(rows, curves);
  const want = backCalculateInflow(
    rows.map((r) => ({ time: `${r.date}T08:00:00+05:30`, levelM: r.levelM!, outflowCumecs: r.outflowCumecs! })),
    curves,
    { expectedIntervalHours: 24 },
  ).slice(1);
  assert.equal(got.length, 7);
  got.forEach((g, i) => {
    assert.equal(g.day, rows[i + 1]!.date);
    assert.equal(g.inflowCumecs, want[i]!.inflowCumecs);
    assert.deepEqual(g.flags, want[i]!.flags);
    assert.equal(g.inputs.curve, "koyna_reservoir_curve.csv (mass-consistent)");
  });
});

test("missing outflow gives null with outflow_missing", () => {
  const rows = week();
  rows[3]!.outflowCumecs = null;
  const r = computeInflow(rows, curves).find((x) => x.day === day(3))!;
  assert.equal(r.inflowCumecs, null);
  assert.ok(r.flags.includes("outflow_missing"));
  assert.equal(r.inputs.outflowCumecs, null);
});

test("missing level gives null with level_missing", () => {
  const rows = week();
  rows[3]!.levelM = null;
  const out = computeInflow(rows, curves);
  const r = out.find((x) => x.day === day(3))!;
  assert.equal(r.inflowCumecs, null);
  assert.ok(r.flags.includes("level_missing"));
  assert.ok(out.find((x) => x.day === day(4))!.flags.includes("time_gap"));
});

test("negative inflow kept and flagged", () => {
  const rows = week();
  rows[4]!.levelM = rows[3]!.levelM! - 0.5;
  rows[4]!.outflowCumecs = 5;
  const r = computeInflow(rows, curves).find((x) => x.day === day(4))!;
  assert.ok(r.inflowCumecs! < 0);
  assert.ok(r.flags.includes("negative_inflow"));
});

test("QC spike removed counts as missing", () => {
  const rows = week();
  rows[3]!.levelM = rows[3]!.levelM! + 5;
  const r = computeInflow(rows, curves).find((x) => x.day === day(3))!;
  assert.equal(r.inflowCumecs, null);
  assert.ok(r.flags.includes("level_missing"));
  assert.equal(r.inputs.levelM, null);
});

test("recomputeInflow reads one prior day and writes only the requested days", async () => {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const rows = week();
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("api.reservoir_daily")) {
        return { rows: rows.map((r) => ({ day: r.date, level_m: r.levelM, outflow_cumecs: r.outflowCumecs })) as T[] };
      }
      return { rows: [] as T[] };
    },
  };
  const n = await recomputeInflow(db, [day(4), day(2)], curves);
  assert.deepEqual(calls[0]!.params, [day(1), day(4)]);
  assert.equal(n, 2);
  const up = calls[1]!;
  assert.ok(up.sql.includes("on conflict (day, method_version) do update"));
  assert.deepEqual(up.params![0], [day(2), day(4)]);
  assert.equal(up.params![1], METHOD_VERSION);
});

test("ingestFfs recomputes inflow for affected days when curves are given", async () => {
  const calls: string[] = [];
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push(sql);
      if (sql.includes("insert into ops.ingest_run")) return { rows: [{ id: 1 }] as T[] };
      if (sql.includes("insert into obs.reading")) return { rows: (params![0] as string[]).map((t) => ({ obs_time: new Date(t) })) as T[] };
      return { rows: [] as T[] };
    },
  };
  const r = await ingestFfs(db, {
    codes: ["HHS"], curves,
    fetcher: async (code) => ({ records: [{ time: "2026-12-01T08:00:00", code, value: 1, qcFlag: "raw" }], skipped: 0 }),
  });
  assert.equal(r.counts.derived, 0);
  assert.ok(calls.some((s) => s.includes("api.reservoir_daily")));
});
