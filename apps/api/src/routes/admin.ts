/**
 * Admin API (/api/v1/admin, Slice 3 part 1). Every route passes the same gate, in this order:
 *   1. a valid Neon Auth token (else 401) with a verified email (else 403);
 *   2. that email may enter right now (ops.admin_enter, else 403), so a removed person loses access on the next request.
 * Officials only read. What starts a run, lists people or shows queries is for staff, here and again in the database.
 * The handler then runs in the same transaction, as rifs_admin_api, with row-level security reading the same list.
 * Nothing here is ever cached.
 */
import { safeErrorTag, type Db } from "@koyna/ingest";
import { Hono } from "hono";
import { z } from "zod";
import calibration from "../../../../data/reference/calibration_scores.json" with { type: "json" };
import parameters from "../../../../data/reference/system_parameters.json" with { type: "json" };
import { checkOutside, checkOwn, OWN_ENDPOINTS, type AdminActions, type OutsideCheck } from "../admin/control.js";
import { accuracy, MIN_EFFICIENCY_N } from "../admin/metrics.js";
import * as sql from "../admin/sql.js";
import type { VerifyToken } from "../admin/verify.js";
import { OBSERVATIONS } from "./forecast.js";
import type { GetDb } from "./v1.js";

export interface AdminDeps {
  getDb: GetDb;
  verify: VerifyToken;
  actions?: AdminActions;
  checks?: OutsideCheck[];
}
type CallSelf = (path: string) => Promise<Response>;
export interface Me { email: string; role: "system_admin" | "admin" | "official"; name: string | null }
type Env = { Variables: { me: Me; db: Db } };
const STAFF_ONLY = ["/users/*", "/log", "/database", "/actions/*"];

const MODEL = "ecmwf_ifs025";
const LEADS = [0, 1, 2, 3] as const;
const PAGE = 50;
const DERIVED_EXCLUDED: string[] = OBSERVATIONS.inflow_derived.excluded_flags;

const runsQuery = z.object({
  kind: z.enum(["ingest", "forecast"]).optional(),
  status: z.enum(["running", "ok", "failed"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
const accuracyQuery = z.object({ days: z.coerce.number().int().min(7).max(3660).default(365) });
const dataQuery = z.object({ year: z.coerce.number().int().min(1900).max(2200).optional() });
const logQuery = z.object({ source: z.enum(["ingest", "forecast", "api", "admin"]).optional() });
const runId = z.coerce.number().int().min(1).max(2_147_483_647);
const invite = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(["system_admin", "admin", "official"]),
  name: z.string().trim().max(80).optional(),
});
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

interface SkillRow {
  lead_day: number; cwc_day: string; pipeline_version: string; inflow_fc: number | null; level_fc: number | null;
  level_hhs: number | null; inflow_fin: number | null; inflow_derived: number | null; derived_flags: string[] | null;
}

/** Status and message for the errors ops.admin_invite / ops.admin_remove raise on purpose. */
const CHANGE_ERRORS: Record<string, [403 | 400 | 404 | 409, string]> = {
  RA001: [403, "not an admin"],
  RA002: [409, "you cannot remove yourself"],
  RA003: [404, "this email is not on the list"],
  RA004: [403, "only a system admin can add or remove admins"],
  "23505": [409, "this email is already on the list"],
  "23514": [400, "not a valid email address"],
};
function changeError(e: unknown) {
  const code = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "";
  return CHANGE_ERRORS[code];
}

export function skillByLead(rows: SkillRow[]) {
  return LEADS.map((lead) => {
    const rs = rows.filter((r) => r.lead_day === lead);
    const trusted = rs.filter((r) => !(r.derived_flags ?? []).some((f) => DERIVED_EXCLUDED.includes(f)));
    return {
      lead_day: lead,
      level: accuracy(rs.map((r) => ({ sim: r.level_fc, obs: r.level_hhs }))),
      inflow_fin: accuracy(rs.map((r) => ({ sim: r.inflow_fc, obs: r.inflow_fin }))),
      inflow_derived: accuracy(trusted.map((r) => ({ sim: r.inflow_fc, obs: r.inflow_derived }))),
    };
  });
}

/** One row per weather run, one error per lead day: forecast minus observed, null where either is missing. */
export function runMatrix(rows: SkillRow[], limit = 45) {
  const runs = new Map<string, { run_day: string; inflow: (number | null)[]; against: (string | null)[]; level: (number | null)[] }>();
  for (const r of rows) {
    const day = new Date(Date.parse(r.cwc_day) - (r.lead_day + 1) * 86_400_000).toISOString().slice(0, 10);
    const row = runs.get(day) ?? { run_day: day, inflow: LEADS.map(() => null), against: LEADS.map(() => null), level: LEADS.map(() => null) };
    runs.set(day, row);
    const trusted = !(r.derived_flags ?? []).some((f) => DERIVED_EXCLUDED.includes(f));
    const [obs, label] = r.inflow_fin !== null ? [r.inflow_fin, "measured"]
      : trusted && r.inflow_derived !== null ? [r.inflow_derived, "derived"] : [null, null];
    if (r.inflow_fc !== null && obs !== null) { row.inflow[r.lead_day] = r.inflow_fc - obs; row.against[r.lead_day] = label; }
    if (r.level_fc !== null && r.level_hhs !== null) row.level[r.lead_day] = r.level_fc - r.level_hhs;
  }
  return [...runs.values()].sort((a, b) => b.run_day.localeCompare(a.run_day)).slice(0, limit);
}

export function adminRoutes({ getDb, verify, actions = {}, checks = [] }: AdminDeps, callSelf: CallSelf) {
  const app = new Hono<Env>();

  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const token = /^Bearer (\S+)$/.exec(c.req.header("Authorization") ?? "")?.[1];
    if (!token) return c.json({ error: "sign in required" }, 401);
    const who = await verify(token);
    if (!who) return c.json({ error: "sign in required" }, 401);
    if (!who.emailVerified) return c.json({ error: "not an admin" }, 403);

    const db = await getDb();
    let open = false;
    try {
      await db.query("begin");
      open = true;
      // Local to this transaction, so the identity can never leak to the next user of a pooled connection.
      await db.query("select set_config('app.admin_email', $1, true), set_config('statement_timeout', '10000', true)", [who.email]);
      const me = (await db.query<Me>("select email, role, name from ops.admin_enter()")).rows[0];
      if (!me) return c.json({ error: "not an admin" }, 403);
      c.set("me", me);
      c.set("db", db);
      if (c.req.path.endsWith("/health")) {
        // These checks take seconds and open their own connections: do not hold a transaction meanwhile.
        await db.query("commit");
        open = false;
        await db.end?.();
        await next();
        return;
      }
      await next();
      if (c.error) return; // the finally block rolls back
      await db.query("commit");
      open = false;
    } finally {
      if (open) await db.query("rollback").catch(() => undefined);
      await db.end?.().catch((e: unknown) => console.error("admin db end error", safeErrorTag(e)));
    }
  });

  for (const path of STAFF_ONLY) {
    app.use(path, async (c, next) => {
      if (c.get("me").role === "official") return c.json({ error: "officials can read only" }, 403);
      await next();
    });
  }

  const meta = (extra: Record<string, unknown> = {}) => ({ generated_at: new Date().toISOString(), ...extra });

  app.get("/me", (c) => c.json({ data: c.get("me"), meta: meta() }));

  app.get("/cycles", async (c) => {
    const now = Date.now();
    const rows = (await c.get("db").query<{ kind: "ingest" | "forecast"; last_ok_at: string | Date | null }>(sql.CYCLES_SQL)).rows;
    const data = rows.map((r) => ({
      ...r,
      overdue: r.last_ok_at === null
        || now - new Date(r.last_ok_at).getTime() > sql.OVERDUE_AFTER_HOURS[r.kind] * 3_600_000,
    }));
    return c.json({ data, meta: meta({ label: "run_metadata", overdue_after_hours: sql.OVERDUE_AFTER_HOURS }) });
  });

  app.get("/runs", async (c) => {
    const q = runsQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid query" }, 400);
    const { kind, status, page } = q.data;
    // One extra row tells whether there is a next page.
    const rows = (await c.get("db").query(sql.RUNS_SQL, [kind ?? null, status ?? null, PAGE + 1, (page - 1) * PAGE])).rows;
    return c.json({ data: rows.slice(0, PAGE), meta: meta({ label: "run_metadata", page, has_more: rows.length > PAGE }) });
  });

  app.get("/runs/forecast/:id", async (c) => {
    const id = runId.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "invalid run id" }, 400);
    const db = c.get("db");
    const run = (await db.query(sql.RUN_SQL, [id.data])).rows[0];
    if (!run) return c.json({ error: "no such run" }, 404);
    // One connection: pg runs these one after another, so do not pretend they are parallel.
    const inflow = (await db.query(sql.RUN_INFLOW_SQL, [id.data])).rows;
    const level = (await db.query(sql.RUN_LEVEL_SQL, [id.data])).rows;
    const rain = (await db.query(sql.RUN_RAIN_SQL, [id.data])).rows;
    const steps = (await db.query(sql.RUN_STEPS_SQL, ["forecast", id.data])).rows;
    return c.json({
      data: { run, inflow, level, rain, steps },
      meta: meta({ label: "forecast", note: "Forecast, not an official warning. Level scenarios are what-if levels with all gates closed." }),
    });
  });

  app.get("/accuracy", async (c) => {
    const q = accuracyQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid query" }, 400);
    const rows = (await c.get("db").query<SkillRow>(sql.ACCURACY_SQL, [MODEL, q.data.days])).rows;
    const days = rows.map((r) => r.cwc_day).sort();
    return c.json({
      data: { by_lead: skillByLead(rows), matrix: runMatrix(rows), calibration },
      meta: meta({
        model: MODEL, days: q.data.days, label: "forecast", observations: OBSERVATIONS,
        pipeline_versions: [...new Set(rows.map((r) => r.pipeline_version))].sort(),
        first_day: days[0] ?? null, last_day: days.at(-1) ?? null, min_efficiency_n: MIN_EFFICIENCY_N,
      }),
    });
  });

  app.get("/data", async (c) => {
    const q = dataQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid query" }, 400);
    const db = c.get("db");
    const years = (await db.query<{ year: number }>(sql.DATA_YEARS_SQL)).rows;
    const year = q.data.year ?? years[0]?.year ?? null;
    const days = year === null ? [] : (await db.query(sql.DATA_DAYS_SQL, [year])).rows;
    return c.json({ data: { years, year, days }, meta: meta({ source: OBSERVATIONS.level.source, observations: OBSERVATIONS }) });
  });

  app.get("/database", async (c) => {
    const db = c.get("db");
    const info = (await db.query(sql.DB_INFO_SQL)).rows[0] ?? null;
    const tables = (await db.query(sql.DB_TABLES_SQL)).rows;
    const activity = (await db.query(sql.DB_ACTIVITY_SQL)).rows;
    return c.json({ data: { info, tables, activity }, meta: meta({ label: "run_metadata" }) });
  });

  app.get("/system", async (c) => {
    const db = c.get("db");
    const info = (await db.query(sql.DB_INFO_SQL)).rows[0] ?? null;
    const steps = (await db.query(sql.LATEST_STEPS_SQL)).rows;
    const hours = (await db.query(sql.API_HOURS_SQL)).rows;
    const activity = (await db.query(sql.DB_ACTIVITY_SQL)).rows;
    return c.json({
      data: { info, steps, hours, activity, actions: { ingest: !!actions.ingest, forecast: !!actions.forecast } },
      meta: meta({ label: "run_metadata" }),
    });
  });

  app.get("/log", async (c) => {
    const q = logQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ error: "invalid query" }, 400);
    return c.json({ data: (await c.get("db").query(sql.LOG_SQL, [q.data.source ?? null])).rows, meta: meta() });
  });

  app.get("/apis", async (c) => {
    const db = c.get("db");
    const routes = (await db.query(sql.API_ROUTES_SQL)).rows;
    const hours = (await db.query(sql.API_HOURS_SQL)).rows;
    return c.json({ data: { routes, hours }, meta: meta() });
  });

  app.get("/health", async (c) => {
    const own = await Promise.all(OWN_ENDPOINTS.map((e) => checkOwn(e.path, e.what, callSelf)));
    const outside = await Promise.all(checks.map(checkOutside));
    return c.json({ data: [...own, ...outside], meta: meta() });
  });

  app.get("/parameters", (c) => c.json({ data: parameters.groups, meta: meta() }));

  app.post("/actions/ingest", async (c) => {
    if (!actions.ingest) return c.json({ error: "not connected" }, 503);
    const db = c.get("db");
    if ((await db.query<{ busy: boolean }>(sql.INGEST_BUSY_SQL)).rows[0]?.busy) return c.json({ error: "an ingest is already running" }, 409);
    await db.query("select ops.admin_log_action('run.ingest', null)");
    c.executionCtx.waitUntil(actions.ingest());
    return c.json({ data: { started: "ingest" }, meta: meta() }, 202);
  });

  app.post("/actions/forecast", async (c) => {
    if (!actions.forecast) return c.json({ error: "not connected" }, 503);
    const parsed = z.object({ force: z.boolean().default(false) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid options" }, 400);
    try {
      await actions.forecast(parsed.data.force);
    } catch (e) {
      console.error("forecast start error", safeErrorTag(e));
      return c.json({ error: "GitHub did not start the forecast" }, 502);
    }
    await c.get("db").query("select ops.admin_log_action('run.forecast', $1)", [parsed.data.force ? "force" : null]);
    return c.json({ data: { started: "forecast" }, meta: meta() }, 202);
  });

  app.get("/users", async (c) => {
    const db = c.get("db");
    const users = (await db.query(sql.USERS_SQL)).rows;
    const audit = (await db.query(sql.AUDIT_SQL)).rows;
    return c.json({ data: { me: c.get("me"), users, audit }, meta: meta() });
  });

  app.post("/users", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const parsed = invite.safeParse(body);
    if (!parsed.success) return c.json({ error: "not a valid email address or role" }, 400);
    try {
      await c.get("db").query("select ops.admin_invite($1, $2, $3)", [parsed.data.email, parsed.data.role, parsed.data.name ?? null]);
    } catch (e) {
      const known = changeError(e);
      if (!known) throw e;
      return c.json({ error: known[1] }, known[0]);
    }
    return c.json({ data: { email: parsed.data.email }, meta: meta() }, 201);
  });

  app.delete("/users/:email", async (c) => {
    const target = email.safeParse(c.req.param("email"));
    if (!target.success) return c.json({ error: "not a valid email address" }, 400);
    try {
      await c.get("db").query("select ops.admin_remove($1)", [target.data]);
    } catch (e) {
      const known = changeError(e);
      if (!known) throw e;
      return c.json({ error: known[1] }, known[0]);
    }
    return c.json({ data: { email: target.data }, meta: meta() });
  });

  return app;
}
