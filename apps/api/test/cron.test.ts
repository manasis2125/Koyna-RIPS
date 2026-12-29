import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import type { Db, Fetcher } from "@koyna/ingest";
import { runScheduledIngest, startForecastIfDue } from "../src/cron.js";

const csv = ["elevation_m,capacity_mcm,area_km2", "600,100,10", "650,200,20"].join("\n");
const curves = buildReservoirCurves(EacCurve.fromCsv(csv, "t"), EacCurve.fromCsv(csv, "t"));

test("runScheduledIngest uses a 10-day IST window", async () => {
  const sinces: (string | undefined)[] = [];
  const fetcher: Fetcher = async (_code, o) => {
    sinces.push(o.since);
    return { records: [], skipped: 0 };
  };
  const queries: string[] = [];
  const db: Db = {
    async query<T>(sql: string) {
      queries.push(sql);
      if (sql.includes("insert into ops.ingest_run")) return { rows: [{ id: 1 }] as T[] };
      return { rows: [] as T[] };
    },
  };
  const r = await runScheduledIngest(db, curves, new Date("2026-12-06T20:00:00Z"), fetcher);
  assert.ok(sinces.length > 0);
  for (const s of sinces) assert.equal(s, "2026-11-27T00:00:00");
  assert.equal(r.status, "ok");
  assert.ok(queries.length >= 2);
});

test("startForecastIfDue starts the forecast on the 08:20, 11:20 and 12:20 UTC runs only, never forced", async () => {
  const started: string[] = [];
  for (let h = 0; h < 24; h++) {
    const at = new Date(Date.UTC(2026, 11, 30, h, 20));
    const r = await startForecastIfDue(at, async (force) => {
      assert.equal(force, false);
      started.push(at.toISOString().slice(11, 16));
    });
    assert.equal(r, [8, 11, 12].includes(h) ? "started" : "not_due");
  }
  assert.deepEqual(started, ["08:20", "11:20", "12:20"]);
});

test("startForecastIfDue reports a missing token, and passes a GitHub refusal on", async () => {
  const at = new Date("2026-12-30T08:20:00Z");
  assert.equal(await startForecastIfDue(at, undefined), "not_connected");
  await assert.rejects(startForecastIfDue(at, async () => { throw new Error("GitHub HTTP 401"); }), /GitHub HTTP 401/);
});
