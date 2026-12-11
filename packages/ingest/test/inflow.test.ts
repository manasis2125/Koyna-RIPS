import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { backCalculateInflow, buildReservoirCurves, EacCurve, type DailyRow } from "@koyna/hydrology";
import { computeInflow, ingestFfs, recomputeInflow, METHOD_VERSION, UPSERT_INFLOW_SQL, type Db } from "../src/index.js";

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
    assert.deepEqual(g.flags, [...want[i]!.flags, ...(i === got.length - 1 ? ["provisional"] : [])]);
    assert.equal(g.inputs.curve, "koyna_reservoir_curve.csv (mass-consistent)");
  });
});

test("the last day of a clean week is provisional, the others are not", () => {
  const out = computeInflow(week(), curves);
  out.forEach((r, i) => assert.equal(r.flags.includes("provisional"), i === out.length - 1, r.day));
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

test("no_prior_day: first complete day after a missing day gets a flag", () => {
  const rows = week();
  rows[0]!.levelM = null;
  const r = computeInflow(rows, curves).find((x) => x.day === day(1))!;
  assert.equal(r.inflowCumecs, null);
  assert.deepEqual(r.flags, ["no_prior_day"]);
});

test("a null inflow never comes back without a flag", () => {
  const scenarios: DailyRow[][] = [];
  for (let k = 0; k < 8; k++) {
    const a = week(); a[k]!.levelM = null; scenarios.push(a);
    const b = week(); b[k]!.outflowCumecs = null; scenarios.push(b);
    const c = week(); c[k]!.levelM = 1000; scenarios.push(c);
  }
  for (const rows of scenarios) for (const r of computeInflow(rows, curves)) {
    if (r.inflowCumecs === null) assert.ok(r.flags.length > 0, `${r.day} null without flag`);
  }
});

function viewDb(rows: DailyRow[], written?: number) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("api.reservoir_daily")) {
        const [lo, hi] = params as string[];
        return { rows: rows.filter((r) => r.date >= lo! && r.date <= hi!).map((r) => ({ day: r.date, level_m: r.levelM, outflow_cumecs: r.outflowCumecs })) as T[] };
      }
      if (sql.includes("insert into der.inflow")) return { rows: (params![0] as string[]).slice(0, written ?? undefined).map((day) => ({ day })) as T[] };
      return { rows: [] as T[] };
    },
  };
  return { db, calls };
}

test("recomputeInflow reads from-3 days (and to+1) and writes only [from, to]", async () => {
  const { db, calls } = viewDb(week());
  const n = await recomputeInflow(db, day(3), day(5), curves);
  assert.deepEqual(calls[0]!.params, [day(0), day(6)]);
  assert.equal(n, 3);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1]!.params![0], [day(3), day(4), day(5)]);
  assert.equal(calls[1]!.params![1], METHOD_VERSION);
});

test("level typo 626.641 inside a 1-day window is removed by QC thanks to context", async () => {
  const rows = [row("2025-08-01", 656.7, 100), row("2025-08-02", 626.641, 100), row("2025-08-03", 656.6, 100)];
  const { db, calls } = viewDb(rows);
  const n = await recomputeInflow(db, "2025-08-02", "2025-08-02", curves);
  assert.equal(n, 1);
  assert.deepEqual(calls[1]!.params![2], [null]);
  assert.deepEqual(JSON.parse((calls[1]!.params![3] as string[])[0]!), ["level_missing"]);
  // the next day must not carry an unflagged huge value
  const next = computeInflow(rows, curves).find((x) => x.day === "2025-08-03")!;
  assert.ok(next.flags.includes("time_gap"));
  assert.ok(Math.abs(next.inflowCumecs!) < 2000, `next day inflow ${next.inflowCumecs}`);
});

test("upsert only rewrites changed rows and the count comes from the returned rows", async () => {
  assert.match(UPSERT_INFLOW_SQL, /where der\.inflow\.inflow_cumecs is distinct from excluded\.inflow_cumecs\s+or der\.inflow\.flags is distinct from excluded\.flags\s+or der\.inflow\.inputs is distinct from excluded\.inputs/);
  assert.match(UPSERT_INFLOW_SQL, /returning day/);
  const { db } = viewDb(week(), 1);
  assert.equal(await recomputeInflow(db, day(3), day(5), curves), 1);
  assert.equal(await recomputeInflow(viewDb(week(), 0).db, day(3), day(5), curves), 0);
});

test("ingestFfs recomputes a range even when nothing was inserted, and a recompute failure fails the run", async () => {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("insert into ops.ingest_run")) return { rows: [{ id: 1 }] as T[] };
      if (sql.includes("api.reservoir_daily")) throw new Error("neon down");
      return { rows: [] as T[] };
    },
  };
  const r = await ingestFfs(db, {
    codes: ["HHS"], curves, since: "2026-11-27T00:00:00", now: new Date("2026-12-06T04:00:00Z"),
    fetcher: async () => ({ records: [], skipped: 0 }),
  });
  assert.equal(r.status, "failed");
  assert.ok(r.errors[0]!.startsWith("inflow:"));
  const sel = calls.find((c) => c.sql.includes("api.reservoir_daily"))!;
  assert.deepEqual(sel.params, ["2026-11-24", "2026-12-07"]);
});

test("ingestFfs skips recompute with neither since nor days", async () => {
  const calls: string[] = [];
  const db: Db = {
    async query<T>(sql: string) {
      calls.push(sql);
      if (sql.includes("insert into ops.ingest_run")) return { rows: [{ id: 1 }] as T[] };
      return { rows: [] as T[] };
    },
  };
  const r = await ingestFfs(db, { codes: ["HHS"], curves, fetcher: async () => ({ records: [], skipped: 0 }) });
  assert.equal(r.counts.derived, undefined);
  assert.ok(!calls.some((s) => s.includes("api.reservoir_daily")));
});
