import { METHOD_VERSION, safeErrorTag, type Db } from "@koyna/ingest";
import { Hono } from "hono";
import { z } from "zod";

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

  app.get("/reservoir/daily", async (c) => {
    const q = dailyQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid query" }, 400);
    const toStr = q.data.to ?? todayIst();
    const to = parseDay(toStr);
    if (to === null) return c.json({ error: "to must be a valid date in YYYY-MM-DD" }, 400);
    const fromStr = q.data.from ?? isoDay(to - (DEFAULT_DAYS - 1) * DAY_MS);
    const from = parseDay(fromStr);
    if (from === null) return c.json({ error: "from must be a valid date in YYYY-MM-DD" }, 400);
    if (from > to) return c.json({ error: "from must not be after to" }, 400);
    if ((to - from) / DAY_MS + 1 > MAX_DAYS) return c.json({ error: `range must not exceed ${MAX_DAYS} days` }, 400);
    const data = await run(DAILY_SQL, [fromStr, toStr]);
    return c.json({ data, meta: meta(DAILY_LABELS) });
  });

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
