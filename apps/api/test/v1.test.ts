import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, mock } from "node:test";
import { createApp } from "../src/app.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const curves = buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC"));

interface Call { sql: string; params?: unknown[] }
function appWith(rows: unknown[]) {
  const calls: Call[] = [];
  let ended = 0;
  const app = createApp(curves, "*", async () => ({
    query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return { rows } as never; },
    end: async () => { ended++; },
  }));
  return { app, calls, ended: () => ended };
}

const row = {
  day: "2026-11-20", level_m: 650.1, storage_mcm: 2100.5, outflow_cumecs: 12, inflow_measured_cumecs: null,
  inflow_derived_cumecs: 30.2, qc_flag: "FOL:validated", method_version: "wb-1.0", inflow_derived_flags: [],
  updated_at: "2026-11-21T00:00:00.000Z",
};

describe("API v1", () => {
  it("daily returns rows and meta", async () => {
    const { app, calls, ended } = appWith([row]);
    const r = await app.request("/api/v1/reservoir/daily?from=2026-11-01&to=2026-11-30");
    assert.equal(r.status, 200);
    const body = await r.json() as { data: unknown[]; meta: Record<string, unknown> };
    assert.deepEqual(body.data, [row]);
    assert.equal(body.meta.source, "CWC FFS 032-UKDPUNE");
    assert.equal(body.meta.method_version, "wb-1.0");
    assert.equal(body.meta.note, "Derived inflow is net of the western powerhouse draw (not in CWC FOL), like CWC FIN.");
    assert.deepEqual(body.meta.labels, {
      level_m: "measured", storage_mcm: "measured", outflow_cumecs: "measured",
      inflow_measured_cumecs: "measured", inflow_derived_cumecs: "derived",
    });
    assert.ok(!Number.isNaN(Date.parse(body.meta.generated_at as string)));
    assert.deepEqual(calls[0]!.params, ["2026-11-01", "2026-11-30"]);
    assert.match(calls[0]!.sql, /day::text as day/);
    assert.match(calls[0]!.sql, /order by day/);
    assert.equal(ended(), 1);
  });

  it("daily defaults to the last 120 days ending today IST", async () => {
    const { app, calls } = appWith([]);
    const r = await app.request("/api/v1/reservoir/daily");
    assert.equal(r.status, 200);
    const [from, to] = calls[0]!.params as string[];
    assert.equal(to, new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));
    assert.equal((Date.parse(to!) - Date.parse(from!)) / 86400e3, 119);
  });

  it("daily rejects from after to", async () => {
    const { app, ended } = appWith([]);
    const r = await app.request("/api/v1/reservoir/daily?from=2026-11-30&to=2026-11-01");
    assert.equal(r.status, 400);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(typeof ((await r.json()) as { error: string }).error, "string");
    assert.equal(ended(), 0);
  });

  it("daily rejects more than 3660 days", async () => {
    const { app } = appWith([]);
    assert.equal((await app.request("/api/v1/reservoir/daily?from=2010-01-01&to=2026-11-30")).status, 400);
    const to = "2026-11-30";
    const minus = (n: number) => new Date(Date.parse(to) - n * 86400e3).toISOString().slice(0, 10);
    assert.equal((await app.request(`/api/v1/reservoir/daily?from=${minus(3660)}&to=${to}`)).status, 400); // 3661 days
    assert.equal((await app.request(`/api/v1/reservoir/daily?from=${minus(3659)}&to=${to}`)).status, 200); // 3660 days
  });

  it("daily rejects bad date", async () => {
    const { app } = appWith([]);
    for (const bad of ["2026-13-01", "2026-02-30", "2026-1-1", "abc"]) {
      const r = await app.request(`/api/v1/reservoir/daily?from=${bad}&to=2026-11-30`);
      assert.equal(r.status, 400, bad);
    }
  });

  it("latest returns one row or null", async () => {
    const a = appWith([row]);
    const r1 = await a.app.request("/api/v1/reservoir/latest");
    assert.deepEqual(((await r1.json()) as { data: unknown }).data, row);
    assert.match(a.calls[0]!.sql, /limit 1/);
    // a future-dated CWC typo must never become the "latest" day
    assert.match(a.calls[0]!.sql, /day <= \(now\(\) at time zone 'Asia\/Kolkata'\)::date/);
    const b = appWith([]);
    const r2 = await b.app.request("/api/v1/reservoir/latest");
    const body = await r2.json() as { data: unknown; meta: unknown };
    assert.equal(body.data, null);
    assert.ok(body.meta);
  });

  it("status returns ingest_status rows", async () => {
    const st = { source: "cwc-ffs", last_status: "ok", newest_obs_time: "2026-11-21T02:30:00.000Z" };
    const { app } = appWith([st]);
    const r = await app.request("/api/v1/status");
    const body = await r.json() as { data: unknown; meta: Record<string, unknown> };
    assert.deepEqual(body.data, [st]);
    assert.deepEqual(body.meta.labels, { newest_obs_time: "measured" });
    assert.equal(body.meta.method_version, "wb-1.0");
    assert.ok(!Number.isNaN(Date.parse(body.meta.server_time as string)));
  });

  it("responses are cacheable", async () => {
    const { app } = appWith([row]);
    for (const u of ["/api/v1/reservoir/daily", "/api/v1/reservoir/latest", "/api/v1/status"]) {
      assert.equal((await app.request(u)).headers.get("cache-control"), "public, max-age=300", u);
    }
  });

  it("db failure gives 500 no-store and still closes", async () => {
    let ended = 0;
    const err = mock.method(console, "error", () => undefined);
    const app = createApp(curves, "*", async () => ({
      query: async () => { throw new Error("password=secret"); },
      end: async () => { ended++; },
    }));
    const r = await app.request("/api/v1/status");
    assert.equal(r.status, 500);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(!JSON.stringify(await r.json()).includes("secret"));
    assert.equal(ended, 1);
    assert.deepEqual(err.mock.calls[0]!.arguments, ["api error", "Error"]);
    err.mock.restore();
  });

  it("a failing end() keeps a good response and logs the tag only", async () => {
    const err = mock.method(console, "error", () => undefined);
    const app = createApp(curves, "*", async () => ({
      query: async () => ({ rows: [row] }) as never,
      end: async () => { throw new Error("postgres://u:password@host/db"); },
    }));
    const r = await app.request("/api/v1/reservoir/latest");
    assert.equal(r.status, 200);
    assert.deepEqual(((await r.json()) as { data: unknown }).data, row);
    assert.equal(r.headers.get("cache-control"), "public, max-age=300");
    assert.deepEqual(err.mock.calls.map((c) => c.arguments), [["api db end error", "Error"]]);
    err.mock.restore();
  });

  it("status selects days_touched, not the full per-day list", async () => {
    const { app, calls } = appWith([]);
    await app.request("/api/v1/status");
    assert.match(calls[0]!.sql, /last_counts, days_touched,/);
  });

  it("old routes work without a db", async () => {
    const app = createApp(curves, "*");
    assert.equal((await app.request("/api/health")).status, 200);
    assert.equal((await app.request("/api/v1/status")).status, 404);
  });
});
