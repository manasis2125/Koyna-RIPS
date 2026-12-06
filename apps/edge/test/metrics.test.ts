import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const curves = buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC"));

describe("GET /api/metrics", () => {
  it("serves Prometheus text with build info", async () => {
    const app = createApp(curves, "*", { build: { version: "1.2.3", commit: "deadbee" } });
    const r = await app.request("/api/metrics");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /text\/plain; version=0\.0\.4/);
    const body = await r.text();
    assert.match(body, /# TYPE koyna_build_info gauge/);
    assert.match(body, /koyna_build_info\{commit="deadbee",version="1\.2\.3"\} 1/);
  });

  it("includes freshness gauges from the snapshot provider", async () => {
    const app = createApp(curves, "*", {
      build: { version: "dev" },
      snapshot: () => ({
        datasets: [{ name: "reservoir_daily", lastObservation: new Date(Date.now() - 3_600_000).toISOString() }],
      }),
    });
    const body = await (await app.request("/api/metrics")).text();
    assert.match(body, /koyna_data_age_seconds\{dataset="reservoir_daily"\} 3600/);
  });

  it("degrades to an error gauge when the snapshot provider throws", async () => {
    const app = createApp(curves, "*", {
      build: { version: "dev" },
      snapshot: () => { throw new Error("db down"); },
    });
    const r = await app.request("/api/metrics");
    assert.equal(r.status, 200);
    assert.match(await r.text(), /koyna_metrics_snapshot_error 1/);
  });
});
