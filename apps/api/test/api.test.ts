import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const app = createApp(buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC")), "*");
const post = (url: string, body: unknown) =>
  app.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("API", () => {
  it("GET /api/health", async () => {
    const r = await app.request("/api/health");
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { status: "ok" });
  });

  it("GET /api/reservoir/eac/lookup by level", async () => {
    const r = await app.request("/api/reservoir/eac/lookup?level=657.9");
    const body = await r.json() as { official: { capacityMcm: number; capacityTmc: number } };
    assert.equal(r.status, 200);
    assert.equal(body.official.capacityMcm, 2650.883);
    assert.ok(Math.abs(body.official.capacityTmc - 93.616) < 0.01);
  });

  it("GET /api/reservoir/eac/lookup by capacity round-trips", async () => {
    const r = await app.request("/api/reservoir/eac/lookup?capacity=2650.883");
    const body = await r.json() as { levelM: number };
    assert.ok(Math.abs(body.levelM - 657.9) < 1e-9);
  });

  it("GET /api/reservoir/eac/lookup rejects out-of-range level with 422", async () => {
    assert.equal((await app.request("/api/reservoir/eac/lookup?level=700")).status, 422);
  });

  it("GET /api/reservoir/eac/lookup requires exactly one parameter", async () => {
    assert.equal((await app.request("/api/reservoir/eac/lookup")).status, 400);
    assert.equal((await app.request("/api/reservoir/eac/lookup?level=640&capacity=1000")).status, 400);
  });

  it("POST /api/reservoir/backcalc returns inflow series", async () => {
    const r = await post("/api/reservoir/backcalc", {
      observations: [
        { time: "2025-07-15T08:00:00+05:30", levelM: 650.0, outflowCumecs: 100 },
        { time: "2025-07-16T08:00:00+05:30", levelM: 650.3, outflowCumecs: 100 },
      ],
    });
    const body = await r.json() as { results: { inflowCumecs: number | null }[] };
    assert.equal(r.status, 200);
    assert.equal(body.results.length, 2);
    // ~0.3 m × ~88 km² ≈ 26.4 MCM/day ≈ 306 m³/s + 100 release
    const q = body.results[1]!.inflowCumecs!;
    assert.ok(q > 380 && q < 430, `inflow ${q}`);
  });

  it("POST /api/reservoir/backcalc validates the body", async () => {
    assert.equal((await post("/api/reservoir/backcalc", { observations: [{ time: "nope", levelM: 650, outflowCumecs: -1 }] })).status, 400);
  });

  it("POST /api/reservoir/backcalc rejects malformed JSON", async () => {
    const r = await app.request("/api/reservoir/backcalc", { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
    assert.equal(r.status, 400);
  });

  it("sends CORS headers and 404s unknown routes", async () => {
    const r = await app.request("/api/nope", { headers: { origin: "http://localhost:3000" } });
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
  });
});
