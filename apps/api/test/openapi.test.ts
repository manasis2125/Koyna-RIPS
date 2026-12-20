import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import spec from "../openapi.json" with { type: "json" };

type Schema = { $ref?: string; type?: string | string[]; properties?: Record<string, Schema>; required?: string[]; items?: Schema; oneOf?: Schema[]; additionalProperties?: unknown };
const schemas = spec.components.schemas as unknown as Record<string, Schema>;
const deref = (s: Schema): Schema => (s.$ref ? schemas[s.$ref.split("/").at(-1)!]! : s);

/** The part of JSON Schema the spec uses; undocumented keys are errors, so the spec cannot fall behind the code. */
function check(value: unknown, s0: Schema, at: string): string[] {
  const s = deref(s0);
  if (s.oneOf) {
    const tries = s.oneOf.map((o) => check(value, o, at));
    return tries.some((t) => t.length === 0) ? [] : tries[0]!;
  }
  const types = [s.type ?? []].flat();
  const got = value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) && types.includes("integer") ? "integer" : typeof value;
  if (!types.includes(got)) return [`${at}: ${got}, documented ${types.join("|")}`];
  if (Array.isArray(value)) return value.flatMap((v, i) => check(v, s.items!, `${at}[${i}]`));
  if (got !== "object" || !s.properties) return [];
  const o = value as Record<string, unknown>;
  return [
    ...(s.required ?? []).filter((k) => !(k in o)).map((k) => `${at}.${k}: missing`),
    ...Object.entries(o).flatMap(([k, v]) => s.properties![k] ? check(v, s.properties![k]!, `${at}.${k}`) : s.additionalProperties ? [] : [`${at}.${k}: not documented`]),
  ];
}

const T = "2026-07-10T00:00:00.000Z", D = "2026-07-11";
const fc = { model: "ecmwf_ifs", model_run_utc: T, issued_at: T, pipeline_version: "fc-1.1", cwc_day: D, lead_day: 0, flags: [], current_release_cumecs: 52.4 };
const row = (sql: string): unknown[] => {
  const ens = (r: object) => [10, 50, 90].map((q) => ({ ...r, model: "ecmwf_ifs025_ensemble", quantile_pct: q }));
  const inflow = { ...fc, quantile_pct: -1, inflow_cumecs: 120.5, release_plan: null, level_m: null, storage_mcm: null };
  const rain = { model: fc.model, model_run_utc: T, cwc_day: D, lead_day: 0, quantile_pct: -1, subbasin: "catchment", rain_mm: 30, evaporation_mm: null, evaporation_mcm: null };
  if (/forecast_rain_latest/.test(sql)) return [rain, ...ens(rain), { ...rain, subbasin: "U-01" }, { ...rain, subbasin: null, rain_mm: null, evaporation_mm: 4, evaporation_mcm: 0.4 }];
  if (/forecast_latest/.test(sql)) return [inflow, ...ens(inflow), { ...inflow, inflow_cumecs: null, release_plan: "no_spill", level_m: 640.1, storage_mcm: 1800 }];
  if (/rain_daily/.test(sql)) return [{ day: D, rain_mm: null, qc_flag: "raw", updated_at: T }];
  if (/lake_evaporation_daily/.test(sql)) return [{ day: D, evaporation_mm: 4, lake_area_km2: null, evaporation_mcm: null, method_version: "ew-1.0", computed_at: T }];
  if (/ingest_status/.test(sql)) return [{ source: "cwc-ffs", last_started_at: T, last_finished_at: T, last_status: "ok", last_ok_at: T, last_counts: { fetched: 1 }, days_touched: 0, newest_obs_time: T, label: "measured" }];
  return [{ day: D, level_m: 640, storage_mcm: null, outflow_cumecs: 60, inflow_measured_cumecs: 0, inflow_derived_cumecs: -4.6, qc_flag: "HHS:raw", method_version: "wb-1.0", inflow_derived_flags: ["negative_inflow"], updated_at: T }];
};
const csv = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const app = createApp(buildReservoirCurves(EacCurve.fromCsv(readFileSync(csv, "utf8"), "Koyna EAC")), "*", async () => ({
  query: async (sql: string) => ({ rows: row(sql) }) as never,
}));

describe("OpenAPI document", () => {
  it("is served by the API", async () => {
    assert.deepEqual(await (await app.request("/api/v1/openapi.json")).json(), spec);
  });

  for (const [p, item] of Object.entries(spec.paths)) {
    it(`${p} answers as documented`, async () => {
      const r = await app.request(`/api/v1${p}`);
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.deepEqual(check(body, item.get.responses["200"].content["application/json"].schema as Schema, p), []);
      // each field carries a label or is bookkeeping: spot check that labels exist at all
      assert.ok(Object.keys((body as { meta: { labels: object } }).meta.labels).length > 0);
      if ("parameters" in item.get) {
        const bad = await app.request(`/api/v1${p}?from=2026-02-30`);
        assert.equal(bad.status, 400);
        assert.deepEqual(check(await bad.json(), schemas.Error!, p), []);
      }
    });
  }

  it("the checker itself notices undocumented and missing fields", () => {
    assert.deepEqual(check({ error: "x", extra: 1 }, schemas.Error!, "e"), ["e.extra: not documented"]);
    assert.deepEqual(check({}, schemas.Error!, "e"), ["e.error: missing"]);
  });
});
