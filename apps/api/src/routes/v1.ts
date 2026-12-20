import { METHOD_VERSION, safeErrorTag, type Db } from "@koyna/ingest";
import { Hono } from "hono";
import { z } from "zod";
import openapi from "../../openapi.json" with { type: "json" };

export type GetDb = () => Promise<Db & { end?(): Promise<void> }>;

const MAX_DAYS = 3660;
const DEFAULT_DAYS = 120;
const DAY_MS = 86_400_000;
const SOURCE = "CWC FFS 032-UKDPUNE";
const NOTE = "Derived inflow is net of the western powerhouse draw (not in CWC FOL), like CWC FIN.";
const DAILY_LABELS = {
  level_m: "measured",
  storage_mcm: "measured",
  outflow_cumecs: "measured",
  inflow_measured_cumecs: "measured",
  inflow_derived_cumecs: "derived",
};

/** Strict YYYY-MM-DD that is a real calendar date. Returns UTC-midnight ms, or null. */
function parseDay(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : t;
}

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const todayIst = () => isoDay(Date.now() + 5.5 * 3_600_000);

const dailyQuery = z.object({ from: z.string().optional(), to: z.string().optional() });

const DAILY_SQL = `select day::text as day, level_m, storage_mcm, outflow_cumecs, inflow_measured_cumecs,
       inflow_derived_cumecs, qc_flag, method_version, inflow_derived_flags, updated_at
  from api.reservoir_daily
 where day >= $1::date and day <= $2::date
 order by day`;

const LATEST_SQL = `select day::text as day, level_m, storage_mcm, outflow_cumecs, inflow_measured_cumecs,
       inflow_derived_cumecs, qc_flag, method_version, inflow_derived_flags, updated_at
  from api.reservoir_daily
 where (level_m is not null or storage_mcm is not null
        or outflow_cumecs is not null or inflow_measured_cumecs is not null)
   and day <= (now() at time zone 'Asia/Kolkata')::date
 order by day desc
 limit 1`;

const RAIN_SQL = `select day::text as day, rain_mm, qc_flag, updated_at
  from api.rain_daily
 where day >= $1::date and day <= $2::date
 order by day`;

const EVAPORATION_SQL = `select day::text as day, ew_mm as evaporation_mm, lake_area_km2, volume_mcm as evaporation_mcm,
       method_version, computed_at
  from api.lake_evaporation_daily
 where day >= $1::date and day <= $2::date
 order by day`;
const RAIN_NOTE = "One gauge at the dam (CWC MPS, 24 h to 08:30 IST), not a catchment mean. Null = CWC reported it missing.";
const EVAPORATION_SOURCE = "Penman open-water evaporation on ECMWF IFS weather (Open-Meteo); lake area from the CWC level";
const EVAPORATION_NOTE =
  "Derived, not measured: no evaporation pan is public for this dam. No lake heat storage, so October to February is " +
  "probably too low. Not used in the water balance.";

const STATUS_SQL = `select source, last_started_at, last_finished_at, last_status, last_ok_at,
       last_counts, days_touched, newest_obs_time, label
  from api.ingest_status
 order by source`;

/**
 * Run one query on a per-request connection, always closed afterwards. A failing close is logged (tag only,
 * never connection details) and does not turn a good result into a 500.
 */
export function queryRunner(getDb: GetDb) {
  return async function run<T>(sql: string, params?: unknown[]): Promise<T[]> {
    const db = await getDb();
    try {
      return (await db.query<T>(sql, params)).rows;
    } finally {
      await db.end?.().catch((e: unknown) => console.error("api db end error", safeErrorTag(e)));
    }
  };
}

export function v1Routes(getDb: GetDb) {
  const run = queryRunner(getDb);

  const meta = (labels: Record<string, string>, extra: Record<string, unknown> = {}) => ({
    source: SOURCE,
    labels,
    method_version: METHOD_VERSION,
    generated_at: new Date().toISOString(),
    note: NOTE,
    ...extra,
  });

  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    // A route may set its own max-age (forecast skill); errors are never cached.
    if (c.res.status !== 200) c.header("Cache-Control", "no-store");
    else if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "public, max-age=300");
  });

  /** The from/to of a daily series, or the message of the 400. */
  const range = (query: Record<string, string>): { from: string; to: string } | { error: string } => {
    const q = dailyQuery.safeParse(query);
    if (!q.success) return { error: "invalid query" };
    const toStr = q.data.to ?? todayIst();
    const to = parseDay(toStr);
    if (to === null) return { error: "to must be a valid date in YYYY-MM-DD" };
    const fromStr = q.data.from ?? isoDay(to - (DEFAULT_DAYS - 1) * DAY_MS);
    const from = parseDay(fromStr);
    if (from === null) return { error: "from must be a valid date in YYYY-MM-DD" };
    if (from > to) return { error: "from must not be after to" };
    if ((to - from) / DAY_MS + 1 > MAX_DAYS) return { error: `range must not exceed ${MAX_DAYS} days` };
    return { from: fromStr, to: toStr };
  };
  const daily = (path: string, sql: string, describe: () => object) =>
    app.get(path, async (c) => {
      const r = range(c.req.query());
      if ("error" in r) return c.json(r, 400);
      return c.json({ data: await run(sql, [r.from, r.to]), meta: describe() });
    });

  daily("/reservoir/daily", DAILY_SQL, () => meta(DAILY_LABELS));
  daily("/rain/daily", RAIN_SQL, () => meta({ rain_mm: "measured" }, { method_version: null, note: RAIN_NOTE }));
  daily("/evaporation/daily", EVAPORATION_SQL, () => meta(
    { evaporation_mm: "derived", lake_area_km2: "derived", evaporation_mcm: "derived" },
    { source: EVAPORATION_SOURCE, method_version: null, note: EVAPORATION_NOTE }));

  app.get("/openapi.json", (c) => c.json(openapi));

  app.get("/reservoir/latest", async (c) => {
    const rows = await run(LATEST_SQL);
    return c.json({ data: rows[0] ?? null, meta: meta(DAILY_LABELS) });
  });

  app.get("/status", async (c) => {
    const data = await run(STATUS_SQL);
    return c.json({
      data,
      meta: meta({ newest_obs_time: "measured" }, { server_time: new Date().toISOString() }),
    });
  });

  return app;
}
