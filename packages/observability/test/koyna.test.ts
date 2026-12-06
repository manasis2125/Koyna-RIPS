import assert from "node:assert/strict";
import { test } from "node:test";
import { buildKoynaMetrics } from "../src/koyna.js";
import { renderPrometheus } from "../src/prometheus.js";

const now = new Date("2026-12-06T12:00:00Z");
const base = { build: { version: "0.1.0", commit: "abc1234" }, now };

test("always exposes build info", () => {
  const metrics = buildKoynaMetrics(base);
  assert.deepEqual(metrics.map((m) => m.name), ["koyna_build_info"]);
  assert.match(renderPrometheus(metrics), /koyna_build_info\{commit="abc1234",version="0.1.0"\} 1/);
});

test("dataset age is measured from now, never negative", () => {
  const metrics = buildKoynaMetrics({
    ...base,
    datasets: [
      { name: "reservoir_daily", lastObservation: "2026-12-05T02:30:00Z" },
      { name: "future", lastObservation: "2026-12-07T00:00:00Z" },
    ],
  });
  const byName = new Map(metrics.map((m) => [m.name, m]));
  const age = byName.get("koyna_data_age_seconds")!;
  assert.equal(age.samples.length, 2);
  assert.equal(age.samples[0]!.value, 33.5 * 3600);
  assert.equal(age.samples[1]!.value, 0, "a future timestamp must not produce a negative age");
  assert.ok(byName.has("koyna_data_last_observation_timestamp_seconds"));
});

test("skips datasets with missing or unparseable timestamps instead of emitting NaN", () => {
  const metrics = buildKoynaMetrics({
    ...base,
    datasets: [{ name: "a", lastObservation: null }, { name: "b", lastObservation: "nope" }],
  });
  assert.deepEqual(metrics.map((m) => m.name), ["koyna_build_info"]);
});

test("ingest failure is only exposed when a failure exists", () => {
  const ok = buildKoynaMetrics({ ...base, ingests: [{ source: "cwc_ffs", lastSuccess: "2026-12-06T03:00:00Z", lastFailure: null }] });
  assert.deepEqual(ok.map((m) => m.name).sort(), [
    "koyna_build_info",
    "koyna_ingest_last_success_timestamp_seconds",
  ]);

  const bad = buildKoynaMetrics({ ...base, ingests: [{ source: "cwc_ffs", lastSuccess: null, lastFailure: "2026-12-06T04:00:00Z" }] });
  assert.ok(bad.some((m) => m.name === "koyna_ingest_last_failure_timestamp_seconds"));
});

test("forecast ok is 1/0 and omitted when unknown", () => {
  const metrics = buildKoynaMetrics({
    ...base,
    forecasts: [
      { model: "gr4j-lumped", lastRun: "2026-12-06T00:00:00Z", ok: true },
      { model: "broken", lastRun: "2026-12-06T00:00:00Z", ok: false },
      { model: "pending", lastRun: "2026-12-06T00:00:00Z", ok: null },
    ],
  });
  const ok = metrics.find((m) => m.name === "koyna_forecast_last_run_ok")!;
  assert.deepEqual(ok.samples.map((s) => [s.labels!.model, s.value]), [["gr4j-lumped", 1], ["broken", 0]]);
});
