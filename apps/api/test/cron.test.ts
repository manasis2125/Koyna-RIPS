import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import type { Db, Fetcher } from "@koyna/ingest";
import { githubWorkflow } from "../src/admin/control.js";
import { FORECAST_START_HOURS_UTC, HEALTH_CHECK_HOURS_UTC, runScheduledIngest, startIfDue } from "../src/cron.js";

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

const startTimes = async (hours: number[]) => {
  const started: string[] = [];
  for (let h = 0; h < 24; h++) {
    const at = new Date(Date.UTC(2026, 11, 30, h, 20));
    const r = await startIfDue(at, hours, async () => { started.push(at.toISOString().slice(11, 16)); });
    assert.equal(r, hours.includes(h) ? "started" : "not_due");
  }
  return started;
};

test("the hourly job starts the forecast and the health check at their own hours only", async () => {
  assert.deepEqual(await startTimes(FORECAST_START_HOURS_UTC), ["08:20", "11:20", "12:20"]);
  assert.deepEqual(await startTimes(HEALTH_CHECK_HOURS_UTC), ["03:20", "09:20", "13:20", "21:20"]);
});

test("startIfDue reports a missing token, and passes a GitHub refusal on", async () => {
  const at = new Date("2026-12-30T08:20:00Z");
  assert.equal(await startIfDue(at, [8], undefined), "not_connected");
  await assert.rejects(startIfDue(at, [8], async () => { throw new Error("GitHub HTTP 401"); }), /GitHub HTTP 401/);
});

test("githubWorkflow asks GitHub to run one workflow on main with the given inputs", async () => {
  const calls: { url: string; body: string }[] = [];
  const answer = (status: number) => (async (url: string, init: { body: string }) => {
    calls.push({ url, body: init.body });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  await githubWorkflow("o/r", "t", "forecast.yml", answer(204))({ force: "false" });
  await githubWorkflow("o/r", "t", "health.yml", answer(204))();
  assert.deepEqual(calls.map((c) => c.url), ["forecast", "health"].map((f) => `https://api.github.com/repos/o/r/actions/workflows/${f}.yml/dispatches`));
  assert.deepEqual(calls.map((c) => JSON.parse(c.body)), [{ ref: "main", inputs: { force: "false" } }, { ref: "main", inputs: {} }]);
  await assert.rejects(githubWorkflow("o/r", "t", "health.yml", answer(403))(), /GitHub HTTP 403/);
});
