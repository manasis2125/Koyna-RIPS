import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { OBSERVATIONS, SKILL_LABELS, SKILL_SQL, skillPerLead, staleness } from "../src/routes/forecast.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const curves = buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC"));

interface Call { sql: string; params?: unknown[] }
function appWith(rows: unknown[], rain: unknown[] = []) {
  const calls: Call[] = [];
  let ended = 0;
  const app = createApp(curves, "*", async () => ({
    query: async (sql: string, params?: unknown[]) => { calls.push({ sql, params }); return { rows: /forecast_rain_latest/.test(sql) ? rain : rows } as never; },
    end: async () => { ended++; },
  }));
  return { app, calls, ended: () => ended };
}

const RUN = {
  model: "ecmwf_ifs", model_run_utc: "2026-07-10T00:00:00.000Z", issued_at: "2026-07-10T08:41:00.000Z",
  pipeline_version: "fc-1.0",
};
const RELEASE = 1234.5; // view column current_release_cumecs: measured FOL of the issue day, same on every row
const inflowRow = (day: string, lead: number, q: number, v: number, flags: string[] = []) => ({
  ...RUN, cwc_day: day, lead_day: lead, quantile_pct: q, inflow_cumecs: v, release_plan: null, level_m: null,
  storage_mcm: null, flags, current_release_cumecs: RELEASE,
});
const levelRow = (day: string, lead: number, plan: string, lvl: number, sto: number, flags: string[] = []) => ({
  ...RUN, cwc_day: day, lead_day: lead, quantile_pct: -1, inflow_cumecs: null, release_plan: plan, level_m: lvl,
  storage_mcm: sto, flags, current_release_cumecs: RELEASE,
});

const ens = (row: object, over: object = {}) => ({ ...row, model: "ecmwf_ifs025_ensemble", ...over });
const rainRow = (code: string | null, day: string, lead: number, q: number, mm: number | null, over: object = {}) => ({
  model: RUN.model, model_run_utc: RUN.model_run_utc, cwc_day: day, lead_day: lead, subbasin: code, quantile_pct: q,
  rain_mm: mm, evaporation_mm: null, evaporation_mcm: null, ...over,
});

const NOTE =
  "Forecast, not an official warning. The level scenarios are what-if levels with ALL SPILLWAY GATES CLOSED and no " +
  "lake evaporation, not predictions of what the dam operator will do: current_release holds the last measured CWC " +
  "release (FOL, FOU fallback) constant, no_spill releases nothing. A level above FRL or MWL shows how much water would have to be " +
  "released, not a level the reservoir is expected to reach.";

interface Body { data: Record<string, unknown> | null; meta: Record<string, unknown> }

describe("API v1 forecast", () => {
  it("latest returns run, inflow, both scenarios", async () => {
    const rows = [
      inflowRow("2026-07-11", 0, -1, 120.5), inflowRow("2026-07-12", 1, -1, 140),
      levelRow("2026-07-11", 0, "current_release", 640.2, 1800.1),
      levelRow("2026-07-12", 1, "current_release", 640.5, 1820.4),
      levelRow("2026-07-11", 0, "no_spill", 640.3, 1805.2),
      levelRow("2026-07-12", 1, "no_spill", 659.6, 2900.0, ["above_frl"]),
    ];
    const { app, calls, ended } = appWith(rows);
    const r = await app.request("/api/v1/forecast/latest");
    assert.equal(r.status, 200);
    const body = await r.json() as Body;
    const d = body.data!;
    assert.deepEqual(d.run, { ...RUN, flags: [], current_release_cumecs: RELEASE });
    assert.deepEqual(d.inflow, [
      { cwc_day: "2026-07-11", lead_day: 0, det: 120.5, range: null },
      { cwc_day: "2026-07-12", lead_day: 1, det: 140, range: null },
    ]);
    assert.deepEqual(d.level, {
      current_release: [
        { cwc_day: "2026-07-11", lead_day: 0, level_m: 640.2, storage_mcm: 1800.1, flags: [] },
        { cwc_day: "2026-07-12", lead_day: 1, level_m: 640.5, storage_mcm: 1820.4, flags: [] },
      ],
      no_spill: [
        { cwc_day: "2026-07-11", lead_day: 0, level_m: 640.3, storage_mcm: 1805.2, flags: [] },
        { cwc_day: "2026-07-12", lead_day: 1, level_m: 659.6, storage_mcm: 2900.0, flags: ["above_frl"] },
      ],
    });
    assert.equal(d.level_unavailable_reason, null);
    assert.equal(body.meta.note, NOTE);
    assert.equal(body.meta.disclaimer, "Public forecast, not an official warning");
    assert.deepEqual(body.meta.authority, { name: "CWC Flood Forecasting System", url: "https://ffs.india-water.gov.in/" });
    assert.equal(body.meta.method_version, "fc-1.0");
    for (const k of ["det", "level_m", "storage_mcm"]) {
      assert.equal((body.meta.labels as Record<string, string>)[k], "forecast", k);
    }
    assert.ok(!Number.isNaN(Date.parse(body.meta.generated_at as string)));
    // reads only the api view, parameterised by model
    assert.match(calls[0]!.sql, /from api\.forecast_latest/);
    assert.doesNotMatch(calls[0]!.sql, /\bfc\./);
    assert.deepEqual(calls[0]!.params, ["ecmwf_ifs", "ecmwf_ifs025_ensemble"]);
    assert.match(calls[1]!.sql, /from api\.forecast_rain_latest/);
    assert.equal(ended(), 2);
  });

  it("latest adds the ensemble range of the same run, whole or not at all", async () => {
    const q = (day: string, lead: number, vals: [number, number][], over: object = {}) => vals.map(([p, v]) => ens(inflowRow(day, lead, p, v), over));
    const rows = [
      inflowRow("2026-07-11", 0, -1, 120.5), inflowRow("2026-07-12", 1, -1, 140),
      ...q("2026-07-11", 0, [[10, 80], [50, 110], [90, 190]]),
      ...q("2026-07-12", 1, [[10, 70], [90, 200]]), // p50 missing
    ];
    const steps = async (r: unknown[]) => ((await (await appWith(r).app.request("/api/v1/forecast/latest")).json()) as Body).data!.inflow as { det: number; range: unknown }[];
    assert.deepEqual((await steps(rows)).map((s) => s.range), [{ p10: 80, p50: 110, p90: 190 }, null]);
    // yesterday's ensemble around today's run is not a range of this forecast
    const old = { model_run_utc: "2026-07-09T00:00:00.000Z" };
    const s = await steps([inflowRow("2026-07-11", 0, -1, 120.5), ...q("2026-07-11", 1, [[10, 80], [50, 110], [90, 190]], old)]);
    assert.deepEqual(s, [{ cwc_day: "2026-07-11", lead_day: 0, det: 120.5, range: null }]);
    // an ensemble without a main run is not a forecast
    assert.equal(((await (await appWith(q("2026-07-11", 0, [[10, 1], [50, 2], [90, 3]])).app.request("/api/v1/forecast/latest")).json()) as Body).data, null);
  });

  it("latest carries rain for the catchment and every sub-basin, and lake evaporation", async () => {
    const d = "2026-07-11";
    const rain = [
      rainRow("U-02", d, 0, -1, 31), rainRow("U-01", d, 0, -1, null), rainRow("catchment", d, 0, -1, 30),
      ...[[10, 12], [50, 28], [90, 55]].map(([p, v]) => ens(rainRow("catchment", d, 0, p!, v!))),
      rainRow(null, d, 0, -1, null, { evaporation_mm: 4.1, evaporation_mcm: 0.39 }),
    ];
    const data = ((await (await appWith([inflowRow(d, 0, -1, 120.5)], rain).app.request("/api/v1/forecast/latest")).json()) as Body).data!;
    assert.deepEqual(data.rain, [{ cwc_day: d, lead_day: 0, det: 30, range: { p10: 12, p50: 28, p90: 55 } }]);
    assert.deepEqual(data.rain_by_subbasin, [
      { code: "U-01", name: "Navja", steps: [{ cwc_day: d, lead_day: 0, rain_mm: null }] },
      { code: "U-02", name: "Vajegaon", steps: [{ cwc_day: d, lead_day: 0, rain_mm: 31 }] },
    ]);
    assert.deepEqual(data.evaporation, [{ cwc_day: d, lead_day: 0, evaporation_mm: 4.1, evaporation_mcm: 0.39 }]);
  });

  it("skill is not public", async () => {
    const { app, calls } = appWith([]);
    assert.equal((await app.request("/api/v1/forecast/skill")).status, 404);
    assert.equal(calls.length, 0);
  });

  it("latest meta carries FRL as a labelled reference value from the salient features", async () => {
    const salient = JSON.parse(readFileSync(
      path.resolve(import.meta.dirname, "../../../data/reference/koyna_salient_features.json"), "utf8"));
    const { app } = appWith([inflowRow("2026-07-11", 0, -1, 120.5)]);
    const meta = ((await (await app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(meta.frl_m, 659.43);
    assert.equal(meta.frl_m, salient.levels_m.frl_cwc_ffs_operational);
    assert.equal((meta.labels as Record<string, string>).frl_m, "reference");
    assert.match(meta.frl_source as string, /koyna_salient_features\.json/);
    // also present when there is no run, so the site can always draw the line
    const empty = ((await (await appWith([]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(empty.frl_m, 659.43);
  });

  it("latest says the level scenarios are what-if levels with all gates closed", async () => {
    const { app, calls } = appWith([levelRow("2026-07-11", 0, "current_release", 663.05, 3300, ["above_frl"])]);
    const body = (await (await app.request("/api/v1/forecast/latest")).json()) as Body;
    const note = body.meta.note as string;
    assert.match(note, /what-if/);
    assert.match(note, /ALL SPILLWAY GATES CLOSED/);
    assert.match(note, /not predictions of what the dam operator will do/);
    assert.match(note, /current_release holds the last measured CWC release \(FOL/);
    assert.match(note, /no_spill releases nothing/);
    const sc = body.meta.scenarios as Record<string, Record<string, unknown>>;
    assert.deepEqual(Object.keys(sc).sort(), ["current_release", "no_spill"]);
    for (const k of ["current_release", "no_spill"]) {
      assert.equal(sc[k]!.gates, "all spillway gates closed", k);
      assert.equal(sc[k]!.kind, "what_if", k);
      assert.equal(sc[k]!.evaporation_mm, 0, k);
    }
    // the release held in current_release is public, measured, from the view's whitelisted number
    assert.equal((body.data!.run as Record<string, unknown>).current_release_cumecs, RELEASE);
    assert.equal((body.meta.labels as Record<string, string>).current_release_cumecs, "measured");
    assert.match(calls[0]!.sql, /current_release_cumecs/);
  });

  it("latest run release is null when CWC had none", async () => {
    const row = { ...inflowRow("2026-07-11", 0, -1, 120.5, ["missing_release"]), current_release_cumecs: null };
    const d = ((await (await appWith([row]).app.request("/api/v1/forecast/latest")).json()) as Body).data!;
    assert.equal((d.run as Record<string, unknown>).current_release_cumecs, null);
  });

  it("latest meta carries MWL as a labelled reference value from the salient features", async () => {
    const salient = JSON.parse(readFileSync(
      path.resolve(import.meta.dirname, "../../../data/reference/koyna_salient_features.json"), "utf8"));
    const meta = ((await (await appWith([]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(meta.mwl_m, salient.levels_m.mwl);
    assert.equal(meta.mwl_m, 661.337);
    assert.equal((meta.labels as Record<string, string>).mwl_m, "reference");
    assert.match(meta.mwl_source as string, /koyna_salient_features\.json levels_m\.mwl/);
    assert.ok((meta.mwl_m as number) > (meta.frl_m as number));
  });

  it("staleness counts whole days from the issue day to today in IST", () => {
    // 2026-07-10 08:41 UTC = 14:11 IST on the run day: age 0
    assert.deepEqual(staleness("2026-07-10", Date.parse("2026-07-10T08:41:00Z")), { age_days: 0, stale: false });
    // next morning IST, before the next run: age 1, not stale
    assert.deepEqual(staleness("2026-07-10", Date.parse("2026-07-11T02:00:00Z")), { age_days: 1, stale: false });
    // IST midnight boundary: 2026-07-11T18:29Z is still 07-11 IST, 18:30Z is 07-12 IST
    assert.deepEqual(staleness("2026-07-10", Date.parse("2026-07-11T18:29:00Z")), { age_days: 1, stale: false });
    assert.deepEqual(staleness("2026-07-10", Date.parse("2026-07-11T18:30:00Z")), { age_days: 2, stale: true });
    assert.deepEqual(staleness("2026-07-10", Date.parse("2026-07-20T06:00:00Z")), { age_days: 10, stale: true });
    assert.deepEqual(staleness(null, Date.parse("2026-07-10T08:41:00Z")), { age_days: null, stale: null });
  });

  it("latest meta carries age_days and stale", async () => {
    // a run from 2026-07-10 read today is old: stale, with the rule and the label
    const meta = ((await (await appWith([inflowRow("2026-07-11", 0, -1, 120.5)]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    const want = staleness("2026-07-10");
    assert.equal(meta.age_days, want.age_days);
    assert.equal(meta.stale, want.stale);
    assert.ok((meta.age_days as number) > 1 && meta.stale === true);
    assert.equal((meta.labels as Record<string, string>).age_days, "run_metadata");
    assert.match(meta.stale_rule as string, /today \(IST\) - issue_day; stale when > 1/);
    // a run issued today is fresh
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const lead0 = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const fresh = ((await (await appWith([inflowRow(lead0, 0, -1, 1)]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(fresh.issue_day, today);
    assert.equal(fresh.age_days, 0);
    assert.equal(fresh.stale, false);
    const empty = ((await (await appWith([]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(empty.age_days, null);
    assert.equal(empty.stale, null);
  });

  it("latest meta carries the issue day and the observation source codes", async () => {
    const rows = [inflowRow("2026-07-11", 0, -1, 120.5), inflowRow("2026-07-12", 1, -1, 140)];
    const { app } = appWith(rows);
    const meta = ((await (await app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    // lead 0 = CWC day t+1, so t = 2026-07-10
    assert.equal(meta.issue_day, "2026-07-10");
    assert.deepEqual(meta.observations, {
      start_level: { label: "measured", source: "CWC FFS 032-UKDPUNE", code: "HHS" },
      release: { label: "measured", source: "CWC FFS 032-UKDPUNE", code: "FOL", fallback_code: "FOU" },
    });
    const empty = ((await (await appWith([]).app.request("/api/v1/forecast/latest")).json()) as Body).meta;
    assert.equal(empty.issue_day, null);
  });

  it("latest with stale start returns level null and reason", async () => {
    const rows = [inflowRow("2026-07-11", 0, -1, 120.5, ["stale_start"]), inflowRow("2026-07-12", 1, -1, 99, ["stale_start"])];
    const { app } = appWith(rows);
    const body = await (await app.request("/api/v1/forecast/latest")).json() as Body;
    const d = body.data!;
    assert.equal(d.level, null);
    assert.equal(d.level_unavailable_reason, "stale_start");
    assert.deepEqual((d.run as { flags: string[] }).flags, ["stale_start"]);
    assert.equal((d.inflow as unknown[]).length, 2);
  });

  it("latest with missing release keeps no_spill and an empty current_release", async () => {
    const rows = [
      inflowRow("2026-07-11", 0, -1, 120.5, ["missing_release"]),
      levelRow("2026-07-11", 0, "no_spill", 640.3, 1805.2, ["missing_release"]),
    ];
    const { app } = appWith(rows);
    const d = (await (await app.request("/api/v1/forecast/latest")).json() as Body).data!;
    assert.deepEqual(d.level, {
      current_release: [],
      no_spill: [{ cwc_day: "2026-07-11", lead_day: 0, level_m: 640.3, storage_mcm: 1805.2, flags: [] }],
    });
    assert.deepEqual((d.run as { flags: string[] }).flags, ["missing_release"]);
  });

  it("latest with no run returns data null", async () => {
    const { app } = appWith([]);
    const r = await app.request("/api/v1/forecast/latest");
    assert.equal(r.status, 200);
    const body = await r.json() as Body;
    assert.equal(body.data, null);
    assert.equal(body.meta.note, NOTE);
    assert.equal(body.meta.method_version, null);
  });

  it("skillPerLead computes nse per lead from fixture", () => {
    const base = { model: "ecmwf_ifs025", pipeline_version: "fc-1.0" };
    const fin = [10, 20, 30, 40, 50];
    const fc = [12, 18, 33, 39, 50];
    const der = [11, 21, 29, 41, 48];
    const hhs = [650, 650.5, 651, 651.5, 652];
    const lfc = [650.1, 650.4, 651.2, 651.5, 651.9];
    const rows: unknown[] = fin.map((_, i) => ({
      ...base, lead_day: 0, cwc_day: `2026-07-1${i}`, inflow_fc: fc[i], level_fc: lfc[i], level_hhs: hhs[i],
      inflow_fin: fin[i], inflow_derived: der[i], derived_flags: i === 2 ? ["time_gap"] : [],
    }));
    rows.push({ ...base, lead_day: 1, cwc_day: "2026-07-11", inflow_fc: 5, level_fc: null, level_hhs: 650,
      inflow_fin: 4, inflow_derived: null, derived_flags: null });
    rows.push({ ...base, lead_day: 1, cwc_day: "2026-07-12", inflow_fc: 7, level_fc: null, level_hhs: 650,
      inflow_fin: 6, inflow_derived: null, derived_flags: null });
    const leads = skillPerLead(rows as never) as unknown as Record<string, number | null>[];
    assert.deepEqual(leads.map((l) => l.lead_day), [0, 1, 2, 3]);
    const close = (a: number | null | undefined, b: number, k: string) => assert.ok(Math.abs((a as number) - b) < 1e-9, `${k}: ${a}`);
    const l0 = leads[0]!;
    assert.equal(l0.n, 5);
    // FIN: sum(e^2) = 18, sum((o - mean)^2) = 1000 -> NSE 0.982; bias 2/5; MAE 8/5
    assert.equal(l0.inflow_fin_n, 5);
    close(l0.inflow_nse_fin, 0.982, "nse_fin");
    close(l0.inflow_bias_fin, 0.4, "bias_fin");
    close(l0.inflow_mae_fin, 1.6, "mae_fin");
    // derived: the time_gap day is excluded -> n 4 < 5 -> NSE null; bias/MAE over the 4 kept days
    assert.equal(l0.inflow_derived_n, 4);
    assert.equal(l0.inflow_nse_derived, null);
    close(l0.inflow_bias_derived, (1 - 3 - 2 + 2) / 4, "bias_der");
    close(l0.inflow_mae_derived, (1 + 3 + 2 + 2) / 4, "mae_der");
    // level vs HHS: sum(e^2) = 0.07, sum((o - mean)^2) = 2.5 -> 0.972; bias 0.1/5; MAE 0.5/5
    assert.equal(l0.level_n, 5);
    close(l0.level_nse, 0.972, "level_nse");
    close(l0.level_bias_m, 0.02, "level_bias");
    close(l0.level_mae_m, 0.1, "level_mae");
    const l1 = leads[1]!;
    assert.equal(l1.n, 2);
    assert.equal(l1.inflow_fin_n, 2);
    assert.equal(l1.inflow_nse_fin, null);
    close(l1.inflow_bias_fin, 1, "l1 bias");
    assert.equal(l1.level_n, 0);
    assert.equal(l1.level_mae_m, null);
    assert.deepEqual(leads[3], {
      lead_day: 3, n: 0, level_n: 0, level_mae_m: null, level_bias_m: null, level_nse: null,
      inflow_fin_n: 0, inflow_mae_fin: null, inflow_bias_fin: null, inflow_nse_fin: null,
      inflow_derived_n: 0, inflow_mae_derived: null, inflow_bias_derived: null, inflow_nse_derived: null,
    });
  });

  it("skill SQL and labels stay covered for the admin API", () => {
    assert.match(SKILL_SQL, /distinct on \(model_run_utc, cwc_day\)/);
    assert.match(SKILL_SQL, /from api\.forecast_skill/);
    assert.doesNotMatch(SKILL_SQL, /\bfc\./);
    const m = "forecast_vs_measured", d = "forecast_vs_derived";
    assert.deepEqual(SKILL_LABELS, {
      level_mae_m: m, level_bias_m: m, level_nse: m, inflow_mae_fin: m, inflow_bias_fin: m, inflow_nse_fin: m,
      inflow_mae_derived: d, inflow_bias_derived: d, inflow_nse_derived: d,
    });
    assert.deepEqual(OBSERVATIONS, {
      level: { label: "measured", source: "CWC FFS 032-UKDPUNE", code: "HHS" },
      inflow_fin: { label: "measured", source: "CWC FFS 032-UKDPUNE", code: "FIN" },
      inflow_derived: { label: "derived", method_version: "wb-1.0", excluded_flags: ["time_gap"] },
    });
  });

  it("cache-control public max-age 300", async () => {
    const { app } = appWith([]);
    const r = await app.request("/api/v1/forecast/latest");
    assert.equal(r.headers.get("cache-control"), "public, max-age=300");
    // the slice-1 routes keep their header
    assert.equal((await app.request("/api/v1/status")).headers.get("cache-control"), "public, max-age=300");
  });

  it("forecast routes need a db", async () => {
    const app = createApp(curves, "*");
    assert.equal((await app.request("/api/v1/forecast/latest")).status, 404);
  });
});
