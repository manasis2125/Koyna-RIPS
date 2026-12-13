import { METHOD_VERSION } from "@koyna/ingest";
import { Hono } from "hono";
import { z } from "zod";
import { queryRunner, type GetDb } from "./v1.js";

/**
 * Public forecast API (Slice 2A). Reads only api.forecast_latest and api.forecast_skill (owner-rights views over
 * fc.*); never fc.* directly. Every forecast number is labelled `forecast`; skill metrics compare a forecast with
 * a CWC measurement (HHS, FIN) or with our derived inflow and are labelled so.
 */

const MODEL = "ecmwf_ifs025"; // the one model the daily pipeline runs (global constraints)
const LEADS = [0, 1, 2, 3] as const;
const MIN_NSE_N = 5; // NSE over fewer days is noise, not skill
const CWC_SOURCE = "CWC FFS 032-UKDPUNE";
const FORECAST_SOURCE = "Koyna RIFS forecast: ECMWF IFS 0.25° (Open-Meteo), bias-corrected rain, lumped GR4J";
const NOTE =
  "Forecast, not an official warning. The level scenarios are what-if levels with ALL SPILLWAY GATES CLOSED and no " +
  "lake evaporation, not predictions of what the dam operator will do: current_release holds the last measured CWC " +
  "release (FOL, FOU fallback) constant, no_spill releases nothing. A level above FRL or MWL shows how much water would have to be " +
  "released, not a level the reservoir is expected to reach.";
/** What each level scenario assumes (spec 6.4; global constraints). Neither is an operator plan. */
const SCENARIOS = {
  current_release: {
    release: "last measured CWC release (FOL, FOU fallback) of the issue day, held constant; value in data.run.current_release_cumecs",
    gates: "all spillway gates closed",
    evaporation_mm: 0,
    kind: "what_if",
  },
  no_spill: { release: "zero release (upper bound)", gates: "all spillway gates closed", evaporation_mm: 0, kind: "what_if" },
};
const DISCLAIMER = "Public forecast, not an official warning";
const AUTHORITY = { name: "CWC Flood Forecasting System", url: "https://ffs.india-water.gov.in/" };
/**
 * FRL the site draws on the level chart (spec 4.5). A copy, not a runtime read: the Worker bundles no JSON reference
 * file. It is the CWC FFS operational FRL, the same value the pipeline flags above_frl against (forecast_core.FRL_M);
 * the design FRL in the same file is 657.90. The API test asserts this equals the file.
 */
const FRL_M = 659.43;
const FRL_SOURCE = "data/reference/koyna_salient_features.json levels_m.frl_cwc_ffs_operational (CWC FFS operational FRL)";
/** Maximum water level (design), same file; a reference line next to FRL. The API test asserts it equals the file. */
const MWL_M = 661.337;
const MWL_SOURCE = "data/reference/koyna_salient_features.json levels_m.mwl (design maximum water level, 2170 ft)";
/** A run whose issue day is more than this many days before today (IST) is stale: a daily run was missed. */
const STALE_AFTER_DAYS = 1;
/** Run-level flags (the view whitelist); any other flag on a row is a per-row level flag. */
const RUN_FLAGS = new Set(["stale_start", "start_lag", "provisional_forcing", "missing_release"]);
/** Reasons a run has no level rows, in the order they are reported. */
const NO_LEVEL_REASONS = ["stale_start", "start_lag"];
/** Derived-inflow days with these flags are left out of the derived metrics (interval too long to trust). */
const DERIVED_EXCLUDED = ["time_gap"];

const LATEST_LABELS = {
  det: "forecast", p10: "forecast", p90: "forecast", level_m: "forecast", storage_mcm: "forecast", frl_m: "reference",
  mwl_m: "reference", current_release_cumecs: "measured", age_days: "run_metadata",
};
/** Where the start state and the current_release scenario come from (the release value is data.run.current_release_cumecs). */
const LATEST_OBSERVATIONS = {
  start_level: { label: "measured", source: CWC_SOURCE, code: "HHS" },
  release: { label: "measured", source: CWC_SOURCE, code: "FOL", fallback_code: "FOU" },
};
const FC_VS_MEASURED = "forecast_vs_measured";
const FC_VS_DERIVED = "forecast_vs_derived";
const SKILL_LABELS = {
  level_mae_m: FC_VS_MEASURED, level_bias_m: FC_VS_MEASURED, level_nse: FC_VS_MEASURED,
  inflow_mae_fin: FC_VS_MEASURED, inflow_bias_fin: FC_VS_MEASURED, inflow_nse_fin: FC_VS_MEASURED,
  inflow_mae_derived: FC_VS_DERIVED, inflow_bias_derived: FC_VS_DERIVED, inflow_nse_derived: FC_VS_DERIVED,
};
const OBSERVATIONS = {
  level: { label: "measured", source: CWC_SOURCE, code: "HHS" },
  inflow_fin: { label: "measured", source: CWC_SOURCE, code: "FIN" },
  inflow_derived: { label: "derived", method_version: METHOD_VERSION, excluded_flags: DERIVED_EXCLUDED },
};

const LATEST_SQL = `select model, model_run_utc, issued_at, pipeline_version, cwc_day::text as cwc_day, lead_day,
       quantile_pct, inflow_cumecs, release_plan, level_m, storage_mcm, flags, current_release_cumecs
  from api.forecast_latest
 where model = $1
 order by cwc_day, release_plan nulls first, quantile_pct`;

// One row per (model run, CWC day): a forced re-run (new pipeline_version) of the same model run must not count
// a day twice, so the newest run wins.
const SKILL_SQL = `select distinct on (model_run_utc, cwc_day)
       lead_day, cwc_day::text as cwc_day, pipeline_version, inflow_fc, level_fc, level_hhs, inflow_fin,
       inflow_derived, derived_flags
  from api.forecast_skill
 where model = $1
   and lead_day between 0 and 3
   and cwc_day > (now() at time zone 'Asia/Kolkata')::date - $2::int
 order by model_run_utc, cwc_day, run_id desc`;

interface LatestRow {
  model: string;
  model_run_utc: string;
  issued_at: string;
  pipeline_version: string;
  cwc_day: string;
  lead_day: number;
  quantile_pct: number;
  inflow_cumecs: number | null;
  release_plan: "current_release" | "no_spill" | null;
  level_m: number | null;
  storage_mcm: number | null;
  flags: string[] | null;
  current_release_cumecs: number | null;
}

interface SkillRow {
  lead_day: number;
  pipeline_version: string;
  inflow_fc: number | null;
  level_fc: number | null;
  level_hhs: number | null;
  inflow_fin: number | null;
  inflow_derived: number | null;
  derived_flags: string[] | null;
}

interface InflowStep { cwc_day: string; lead_day: number; det: number | null; p10: number | null; p90: number | null }
interface LevelStep { cwc_day: string; lead_day: number; level_m: number | null; storage_mcm: number | null; flags: string[] }

const skillQuery = z.object({ window: z.enum(["30", "90", "365"]).default("90") });

/** Shape the latest-run rows: inflow by CWC day (det, p10, p90) and the two level scenarios. */
const DAY_MS = 86_400_000;

/** Issue day t: the last complete CWC day the run starts from. Lead k is CWC day t+1+k. */
export function issueDay(rows: LatestRow[]): string | null {
  const r = rows[0];
  if (!r) return null;
  return new Date(Date.parse(`${r.cwc_day}T00:00:00Z`) - (r.lead_day + 1) * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Age of the run in whole days: today (IST) minus the issue day. A run made today is 0 (issue day t = the run's UTC
 * date, published 14:00 IST); tomorrow morning, before the next run, it is 1; more than 1 means a daily run was missed.
 */
export function staleness(issue: string | null, nowMs: number = Date.now()): { age_days: number | null; stale: boolean | null } {
  if (issue === null) return { age_days: null, stale: null };
  const todayIst = Date.parse(`${new Date(nowMs + 5.5 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`);
  const age = Math.round((todayIst - Date.parse(`${issue}T00:00:00Z`)) / DAY_MS);
  return { age_days: age, stale: age > STALE_AFTER_DAYS };
}

export function shapeLatest(rows: LatestRow[]) {
  const first = rows[0];
  if (!first) return null;
  const runFlags = [...new Set(rows.flatMap((r) => (r.flags ?? []).filter((f) => RUN_FLAGS.has(f))))].sort();
  const inflow = new Map<string, InflowStep>();
  const level: { current_release: LevelStep[]; no_spill: LevelStep[] } = { current_release: [], no_spill: [] };
  for (const r of rows) {
    if (r.release_plan === null) {
      const s = inflow.get(r.cwc_day) ?? { cwc_day: r.cwc_day, lead_day: r.lead_day, det: null, p10: null, p90: null };
      if (r.quantile_pct === -1) s.det = r.inflow_cumecs;
      else if (r.quantile_pct === 10) s.p10 = r.inflow_cumecs;
      else if (r.quantile_pct === 90) s.p90 = r.inflow_cumecs;
      inflow.set(r.cwc_day, s);
    } else if (r.quantile_pct === -1) {
      level[r.release_plan].push({
        cwc_day: r.cwc_day, lead_day: r.lead_day, level_m: r.level_m, storage_mcm: r.storage_mcm,
        flags: (r.flags ?? []).filter((f) => !RUN_FLAGS.has(f)),
      });
    }
  }
  const hasLevel = level.current_release.length + level.no_spill.length > 0;
  return {
    run: {
      model: first.model, model_run_utc: first.model_run_utc, issued_at: first.issued_at,
      pipeline_version: first.pipeline_version, flags: runFlags,
      current_release_cumecs: isNum(first.current_release_cumecs) ? first.current_release_cumecs : null,
    },
    inflow: [...inflow.values()],
    level: hasLevel ? level : null,
    level_unavailable_reason: hasLevel ? null : (NO_LEVEL_REASONS.find((f) => runFlags.includes(f)) ?? "no_level_rows"),
  };
}

interface Metrics { n: number; mae: number | null; bias: number | null; nse: number | null }

/** n, MAE, bias (mean f - o) and NSE = 1 - sum (f - o)^2 / sum (o - mean o)^2; NSE null below MIN_NSE_N. */
export function metrics(pairs: [number, number][]): Metrics {
  const n = pairs.length;
  if (n === 0) return { n, mae: null, bias: null, nse: null };
  let sumErr = 0, sumAbs = 0, sse = 0, sumObs = 0;
  for (const [f, o] of pairs) {
    sumErr += f - o;
    sumAbs += Math.abs(f - o);
    sse += (f - o) ** 2;
    sumObs += o;
  }
  const mean = sumObs / n;
  const sst = pairs.reduce((a, [, o]) => a + (o - mean) ** 2, 0);
  const nse = n >= MIN_NSE_N && sst > 0 ? 1 - sse / sst : null;
  return { n, mae: sumAbs / n, bias: sumErr / n, nse };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pairOf = (f: number | null, o: number | null): [number, number] | null => (isNum(f) && isNum(o) ? [f, o] : null);

export function skillPerLead(rows: SkillRow[]) {
  return LEADS.map((lead) => {
    const rs = rows.filter((r) => r.lead_day === lead);
    const lvl = metrics(rs.map((r) => pairOf(r.level_fc, r.level_hhs)).filter((p) => p !== null));
    const fin = metrics(rs.map((r) => pairOf(r.inflow_fc, r.inflow_fin)).filter((p) => p !== null));
    const der = metrics(rs
      .filter((r) => !(r.derived_flags ?? []).some((f) => DERIVED_EXCLUDED.includes(f)))
      .map((r) => pairOf(r.inflow_fc, r.inflow_derived)).filter((p) => p !== null));
    return {
      lead_day: lead, n: rs.length,
      level_n: lvl.n, level_mae_m: lvl.mae, level_bias_m: lvl.bias, level_nse: lvl.nse,
      inflow_fin_n: fin.n, inflow_mae_fin: fin.mae, inflow_bias_fin: fin.bias, inflow_nse_fin: fin.nse,
      inflow_derived_n: der.n, inflow_mae_derived: der.mae, inflow_bias_derived: der.bias, inflow_nse_derived: der.nse,
    };
  });
}

export function forecastRoutes(getDb: GetDb) {
  const run = queryRunner(getDb);

  const meta = (labels: Record<string, string>, methodVersion: string | null, extra: Record<string, unknown> = {}) => ({
    source: FORECAST_SOURCE,
    labels,
    method_version: methodVersion,
    generated_at: new Date().toISOString(),
    note: NOTE,
    disclaimer: DISCLAIMER,
    authority: AUTHORITY,
    ...extra,
  });

  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    if (c.res.status !== 200) c.header("Cache-Control", "no-store");
  });

  app.get("/latest", async (c) => {
    const rows = await run<LatestRow>(LATEST_SQL, [MODEL]);
    const data = shapeLatest(rows);
    const issue = issueDay(rows);
    c.header("Cache-Control", "public, max-age=300");
    return c.json({
      data,
      meta: meta(LATEST_LABELS, data?.run.pipeline_version ?? null, {
        issue_day: issue, ...staleness(issue), stale_rule: `age_days = today (IST) - issue_day; stale when > ${STALE_AFTER_DAYS}`,
        frl_m: FRL_M, frl_source: FRL_SOURCE, mwl_m: MWL_M, mwl_source: MWL_SOURCE, scenarios: SCENARIOS,
        observations: LATEST_OBSERVATIONS,
      }),
    });
  });

  app.get("/skill", async (c) => {
    const q = skillQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "window must be one of 30, 90, 365" }, 400);
    const windowDays = Number(q.data.window);
    const rows = await run<SkillRow>(SKILL_SQL, [MODEL, windowDays]);
    const versions = [...new Set(rows.map((r) => r.pipeline_version))].sort();
    c.header("Cache-Control", "public, max-age=3600");
    return c.json({
      data: { model: MODEL, window_days: windowDays, pipeline_versions: versions, leads: skillPerLead(rows) },
      meta: meta(SKILL_LABELS, versions.at(-1) ?? null, { observations: OBSERVATIONS }),
    });
  });

  return app;
}
