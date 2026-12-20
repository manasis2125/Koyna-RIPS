import type { PGlite } from "@electric-sql/pglite";
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { accuracy } from "../src/admin/metrics.js";
import { neonAuthVerifier } from "../src/admin/verify.js";
import { createApp } from "../src/app.js";
import { adminDatabase, asAdminApi } from "./admin-db.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const curves = buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC"));

const AUTH_URL = "https://ep-test.neonauth.example.tech/neondb/auth";
const ORIGIN = new URL(AUTH_URL).origin;
const ADMIN = "admin@example.org";
const OUTSIDER = "outsider@example.org";

const ROUTES: [method: string, path: string][] = [
  ["GET", "/me"], ["GET", "/cycles"], ["GET", "/runs"], ["GET", "/runs/forecast/1"], ["GET", "/accuracy"],
  ["GET", "/data"], ["GET", "/database"],
  ["GET", "/system"], ["GET", "/log"], ["GET", "/apis"], ["GET", "/health"], ["GET", "/parameters"],
  ["POST", "/actions/ingest"], ["POST", "/actions/forecast"], ["GET", "/users"], ["POST", "/users"], ["DELETE", `/users/${OUTSIDER}`],
];

let pg: PGlite;
let app: ReturnType<typeof createApp>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;

interface TokenOptions { verified?: boolean; issuer?: string; expires?: string; key?: CryptoKey }
const token = (email: string, o: TokenOptions = {}) =>
  new SignJWT({ email, emailVerified: o.verified ?? true })
    .setProtectedHeader({ alg: "EdDSA", kid: "k1" }).setSubject("user-1")
    .setIssuer(o.issuer ?? ORIGIN).setAudience(ORIGIN).setIssuedAt().setExpirationTime(o.expires ?? "15m")
    .sign(o.key ?? keys.privateKey);

async function call(method: string, route: string, bearer?: string, body?: unknown) {
  const res = await app.request(`/api/v1/admin${route}`, {
    method,
    headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, cache: res.headers.get("Cache-Control"), body: await res.json() as any };
}

before(async () => {
  keys = await generateKeyPair("EdDSA", { extractable: true });
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "EdDSA" };
  pg = await adminDatabase();
  await pg.exec(`
    insert into ops.admin_user (email, role, name, invited_by) values ('${ADMIN}', 'system_admin', 'Test Admin', 'operator');
    insert into ops.ingest_run (source, started_at, finished_at, status, error, counts) values
      ('cwc_ffs', now() - interval '3 hours', now() - interval '3 hours', 'ok', null, '{"inserted": 4, "days": ["2026-07-01"]}'),
      ('cwc_ffs', now() - interval '2 hours', null, 'running', null, null),
      ('cwc_ffs', now() - interval '1 hour', now() - interval '1 hour', 'failed', 'timeout', null);
    insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, state, inputs) values
      ('ecmwf_ifs025', '2026-07-10T08:40Z', 'fc-1.0', 'ok', '2026-07-10T00:00Z', '{"secret": 1}', '{"flags": ["start_lag"]}');
    insert into fc.inflow (run_id, valid_time, quantile_pct, value_cumecs) values
      (1, '2026-07-11T02:30Z', -1, 120), (1, '2026-07-11T02:30Z', 90, 200), (1, '2026-07-12T02:30Z', -1, 90);
    insert into fc.level (run_id, valid_time, quantile_pct, release_plan, level_m, storage_mcm) values
      (1, '2026-07-11T02:30Z', -1, 'current_release', 640.5, 1800);
    insert into obs.reading (station_id, code, obs_time, value) values
      ('032-UKDPUNE', 'HHS', '2026-07-11T02:30Z', 640.2), ('032-UKDPUNE', 'FIN', '2026-07-11T02:30Z', 100),
      ('032-UKDPUNE', 'HHS', '2026-07-13T02:30Z', 641);
  `);
  app = createApp(curves, "*", undefined, {
    getDb: asAdminApi(pg), verify: neonAuthVerifier(AUTH_URL, createLocalJWKSet({ keys: [jwk] })),
  });
});
after(() => pg.close());

describe("admin API access", () => {
  for (const [method, route] of ROUTES) {
    it(`${method} ${route} refuses a signed-out caller and a signed-in outsider`, async () => {
      const body = method === "POST" ? { email: OUTSIDER } : undefined;
      const out = await call(method, route, undefined, body);
      assert.equal(out.status, 401);
      assert.equal(out.cache, "no-store");
      assert.equal(out.body.data, undefined);
      const outsider = await call(method, route, await token(OUTSIDER), body);
      assert.equal(outsider.status, 403);
      assert.equal(outsider.cache, "no-store");
      assert.equal(outsider.body.data, undefined);
    });
  }

  it("refuses an admin address that Google has not verified", async () => {
    assert.equal((await call("GET", "/me", await token(ADMIN, { verified: false }))).status, 403);
  });

  it("refuses expired, foreign and forged tokens", async () => {
    const other = await generateKeyPair("EdDSA");
    assert.equal((await call("GET", "/me", await token(ADMIN, { expires: "-1m" }))).status, 401);
    assert.equal((await call("GET", "/me", await token(ADMIN, { issuer: "https://elsewhere.example" }))).status, 401);
    assert.equal((await call("GET", "/me", await token(ADMIN, { key: other.privateKey }))).status, 401);
    assert.equal((await call("GET", "/me", "not-a-token")).status, 401);
  });

  it("is not mounted when the Worker has no admin settings", async () => {
    const res = await createApp(curves, "*").request("/api/v1/admin/me");
    assert.equal(res.status, 404);
  });
});

describe("system control", () => {
  const started: string[] = [];
  const controlled = async (actions: object, method: string, route: string, body?: unknown) => {
    const a = createApp(curves, "*", undefined, {
      getDb: asAdminApi(pg), verify: async () => ({ email: ADMIN, emailVerified: true }) as never, actions,
      checks: [{ name: "down", what: "x", run: async () => { throw new Error("postgres://u:p@h/db refused"); } }],
    });
    const pending: Promise<unknown>[] = [];
    const res = await a.request(`/api/v1/admin${route}`, {
      method, headers: { Authorization: "Bearer t", "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
    }, {}, { waitUntil: (p: Promise<unknown>) => { pending.push(p); }, passThroughOnException() {} } as never);
    await Promise.all(pending);
    return { status: res.status, body: await res.json() as any };
  };

  it("shows actions without their settings as not connected", async () => {
    assert.equal((await controlled({}, "POST", "/actions/forecast")).status, 503);
    assert.deepEqual((await controlled({}, "GET", "/system")).body.data.actions, { ingest: false, forecast: false });
  });

  it("starts runs, and writes down who started them", async () => {
    const actions = { ingest: async () => { started.push("ingest"); }, forecast: async (f: boolean) => { started.push(`forecast ${f}`); } };
    assert.equal((await controlled(actions, "POST", "/actions/ingest")).status, 202);
    assert.equal((await controlled(actions, "POST", "/actions/forecast", { force: true })).status, 202);
    assert.equal((await controlled(actions, "POST", "/actions/forecast", { force: "yes" })).status, 400);
    assert.deepEqual(started, ["ingest", "forecast true"]);
    const log = await controlled({}, "GET", "/log?source=admin");
    assert.deepEqual(log.body.data.map((l: any) => [l.message, l.detail]), [["run.forecast force", ADMIN], ["run.ingest", ADMIN]]);
    await pg.exec("delete from ops.audit");
  });

  it("does not log a forecast that GitHub refused", async () => {
    const r = await controlled({ forecast: async () => { throw new Error("GitHub HTTP 401"); } }, "POST", "/actions/forecast");
    assert.equal(r.status, 502);
    assert.equal((await controlled({}, "GET", "/log?source=admin")).body.data.length, 0);
  });

  it("refuses a second ingest while one is running", async () => {
    await pg.exec("insert into ops.ingest_run (source, status) values ('busy', 'running')");
    assert.equal((await controlled({ ingest: async () => { throw new Error("must not run"); } }, "POST", "/actions/ingest")).status, 409);
    await pg.exec("delete from ops.ingest_run where source = 'busy'");
  });

  it("health reports what is down without its connection string", async () => {
    const { body } = await controlled({}, "GET", "/health");
    assert.equal(body.data.find((c: any) => c.name === "/api/health").ok, true);
    const down = body.data.find((c: any) => c.name === "down");
    assert.equal(down.ok, false);
    assert.equal(JSON.stringify(body).includes("u:p@"), false);
  });

  it("counts requests by route pattern, and leaves its own checks out", async () => {
    const seen: string[] = [];
    const a = createApp(curves, "*", undefined, { getDb: asAdminApi(pg), verify: async () => ({ email: ADMIN, emailVerified: true }) as never },
      (r) => { seen.push(`${r.method} ${r.route} ${r.status}`); });
    const h = { headers: { Authorization: "Bearer t" } };
    await a.request("/api/v1/admin/runs/forecast/1", h);
    await a.request("/api/not/here");
    await a.request("/api/v1/admin/health", h);
    assert.deepEqual(seen, ["GET /api/v1/admin/runs/forecast/:id 200", "GET unknown path 404", "GET /api/v1/admin/health 200"]);
  });

  it("the database keeps steps and counts, and hides both from anyone else", async () => {
    await pg.exec("set role rifs_ingest");
    const key = "00000000-0000-4000-8000-000000000001";
    const id = (await pg.query<{ id: number }>("select ops.step_begin('ingest', $1, 1, 'CWC HHS') as id", [key])).rows[0]!.id;
    await pg.query("select ops.step_end($1, 'ok', '{\"new\": 2}', null)", [id]);
    await pg.query("select ops.step_end($1, 'failed', null, 'late')", [id]);
    await assert.rejects(pg.query("select * from ops.run_step"));
    await pg.exec("reset role; set role rifs_admin_api; select ops.record_api_request('GET', '/x', 500, 10); select ops.record_api_request('GET', '/x', 500, 30)");
    assert.equal((await pg.query("select * from ops.api_minute")).rows.length, 0);
    await pg.exec("reset role");
    const system = (await controlled({}, "GET", "/system")).body.data;
    assert.deepEqual(system.steps.map((s: any) => [s.step, s.status, s.detail]), [["CWC HHS", "ok", { new: 2 }]]);
    assert.equal(system.hours.length, 24);
    assert.equal(system.hours.at(-1).errors, 2);
    const route = (await controlled({}, "GET", "/apis")).body.data.routes[0];
    assert.deepEqual([route.route, route.requests, route.avg_ms, route.max_ms], ["/x", 2, 20, 30]);
  });
});

describe("admin API for an admin", () => {
  it("matches the email whatever its case", async () => {
    const r = await call("GET", "/me", await token("Admin@Example.org"));
    assert.equal(r.status, 200);
    assert.equal(r.body.data.email, ADMIN);
    assert.equal(r.cache, "no-store");
  });

  it("cycles show the last run, the last good run, stuck and overdue", async () => {
    const { body } = await call("GET", "/cycles", await token(ADMIN));
    const ingest = body.data.find((r: any) => r.kind === "ingest");
    assert.equal(ingest.last_status, "failed");
    assert.equal(ingest.last_error, "timeout");
    assert.equal(ingest.runs_7d, 3);
    assert.equal(ingest.failed_7d, 1);
    assert.equal(ingest.overdue, true);
    assert.ok(ingest.last_ok_at);
  });

  it("runs can be filtered, and a dead running run is marked stuck", async () => {
    const t = await token(ADMIN);
    const running = await call("GET", "/runs?kind=ingest&status=running", t);
    assert.equal(running.body.data.length, 1);
    assert.equal(running.body.data[0].stuck, true);
    const ok = await call("GET", "/runs?kind=ingest&status=ok", t);
    assert.deepEqual(ok.body.data[0].counts, { inserted: 4 });
    assert.equal((await call("GET", "/runs?kind=other", t)).status, 400);
  });

  it("a forecast run opens with every quantile and never the model state", async () => {
    const t = await token(ADMIN);
    const { body } = await call("GET", "/runs/forecast/1", t);
    assert.equal(body.meta.label, "forecast");
    assert.deepEqual(body.data.inflow.map((r: any) => [r.cwc_day, r.quantile_pct, r.value_cumecs]),
      [["2026-07-11", -1, 120], ["2026-07-11", 90, 200], ["2026-07-12", -1, 90]]);
    assert.equal("state" in body.data.run, false);
    assert.equal((await call("GET", "/runs/forecast/99", t)).status, 404);
    assert.equal((await call("GET", "/runs/forecast/x", t)).status, 400);
  });

  it("accuracy pairs forecasts with measured days only, and carries the calibration scores", async () => {
    const { body } = await call("GET", "/accuracy?days=3660", await token(ADMIN));
    const lead0 = body.data.by_lead[0];
    assert.equal(lead0.inflow_fin.n, 1);
    assert.equal(lead0.inflow_fin.rmse, 20);
    assert.equal(lead0.inflow_fin.pbias_pct, 20);
    assert.equal(lead0.inflow_fin.kge, null);
    assert.ok(Math.abs(lead0.level.rmse - 0.3) < 1e-9);
    assert.equal(lead0.inflow_derived.n, 0);
    assert.equal(lead0.inflow_derived.rmse, null);
    assert.equal(body.data.by_lead[1].inflow_fin.n, 0);
    assert.equal(body.data.calibration.scores.length, 4);
  });

  it("data lists missing days as missing, never as zero", async () => {
    const { body } = await call("GET", "/data?year=2026", await token(ADMIN));
    const year = body.data.years.find((y: any) => y.year === 2026);
    assert.ok(year.missing_level >= 1);
    const gap = body.data.days.find((d: any) => d.day === "2026-07-12");
    assert.equal(gap.level_m, null);
    assert.equal(gap.inflow_measured_cumecs, null);
  });

  it("database reports tables and no client address", async () => {
    const { body } = await call("GET", "/database", await token(ADMIN));
    assert.ok(body.data.info.size_bytes > 0);
    assert.equal(body.data.info.schema_revision, "test");
    assert.ok(body.data.tables.some((t: any) => t.table_name === "obs.reading" && t.total_bytes > 0 && t.last_write));
    assert.equal(JSON.stringify(body.data.activity).includes("client_addr"), false);
  });

  it("invite, then remove: access follows the list at once and both are audited", async () => {
    const t = await token(ADMIN);
    const guest = await token("guest@example.org");
    assert.equal((await call("POST", "/users", t, { email: "nonsense", role: "admin" })).status, 400);
    assert.equal((await call("POST", "/users", t, { email: " Guest@Example.org ", role: "admin" })).status, 201);
    assert.equal((await call("POST", "/users", t, { email: "guest@example.org", role: "official" })).status, 409);
    assert.equal((await call("GET", "/me", guest)).status, 200);
    assert.equal((await call("DELETE", "/users/guest%40example.org", t)).status, 200);
    assert.equal((await call("GET", "/me", guest)).status, 403);
    assert.equal((await call("DELETE", "/users/guest%40example.org", t)).status, 404);
    const { body } = await call("GET", "/users", t);
    assert.deepEqual(body.data.users.map((u: any) => u.email), [ADMIN]);
    assert.deepEqual(body.data.audit.map((a: any) => [a.actor, a.action, a.target]),
      [[ADMIN, "admin.remove", "guest@example.org"], [ADMIN, "admin.invite.admin", "guest@example.org"]]);
  });

  it("an admin cannot remove themself, so one admin always remains", async () => {
    assert.equal((await call("DELETE", `/users/${ADMIN}`, await token(ADMIN))).status, 409);
  });
});

describe("roles", () => {
  const OFFICIAL = "ee.ukd@cwc.gov.in";
  const READ_ONLY = ["/me", "/cycles", "/runs", "/runs/forecast/1", "/accuracy", "/data", "/system", "/apis", "/parameters"];
  after(() => pg.exec(`delete from ops.admin_user where email <> '${ADMIN}'; delete from ops.audit`));

  it("CWC and Maharashtra WRD addresses get in without an invitation, look-alikes do not", async () => {
    for (const e of [OFFICIAL, "se@wrd.maharashtra.gov.in", "cewrd.punewrd@maharashtra.gov.in"]) {
      const r = await call("GET", "/me", await token(e));
      assert.deepEqual([r.status, r.body.data?.role], [200, "official"], e);
      assert.equal((await call("GET", "/me", await token(e, { verified: false }))).status, 403, e);
    }
    for (const e of ["x@gmail.com", "x@nic.in", "x@maharashtra.gov.in", "x@notcwc.gov.in", "x@cwc.gov.in.example.org",
      "x@evil.cwc.gov.in", "x@cwcxgov.in", "wrd@example.org", "x@pwd.maharashtra.gov.in"]) {
      assert.equal((await call("GET", "/me", await token(e))).status, 403, e);
    }
  });

  it("an official reads, but starts nothing and sees no people, log or queries", async () => {
    const t = await token(OFFICIAL);
    for (const r of READ_ONLY) assert.equal((await call("GET", r, t)).status, 200, r);
    assert.deepEqual((await call("GET", "/system", t)).body.data.activity, []);
    for (const [m, r] of [["POST", "/actions/ingest"], ["POST", "/actions/forecast"], ["GET", "/log"], ["GET", "/database"],
      ["GET", "/users"], ["POST", "/users"], ["DELETE", "/users/se%40wrd.maharashtra.gov.in"]] as const) {
      assert.equal((await call(m, r, t, m === "POST" ? { email: "y@example.org", role: "official" } : undefined)).status, 403, r);
    }
  });

  it("the database refuses an official on its own", async () => {
    const db = await asAdminApi(pg)();
    try {
      for (const q of ["ops.admin_log_action('run.forecast', null)", "ops.admin_invite('y@example.org', 'official', null)", `ops.admin_remove('${ADMIN}')`]) {
        await db.query("begin");
        await db.query("select set_config('app.admin_email', $1, true)", [OFFICIAL]);
        assert.equal((await db.query("select 1 from ops.admin_user")).rows.length, 0);
        assert.equal((await db.query("select 1 from ops.audit")).rows.length, 0);
        await assert.rejects(db.query(`select ${q}`), /not an admin/, q);
        await db.query("rollback");
      }
    } finally { await db.end(); }
  });

  it("an admin manages officials only; a blocked official stays out until invited again", async () => {
    const boss = await token(ADMIN), admin = await token("manager@example.org"), official = await token(OFFICIAL);
    assert.equal((await call("POST", "/users", boss, { email: "manager@example.org", role: "admin", name: "Manager" })).status, 201);
    assert.equal((await call("GET", "/me", admin)).body.data.name, "Manager");
    assert.equal((await call("POST", "/users", admin, { email: "z@example.org", role: "admin" })).status, 403);
    assert.equal((await call("DELETE", `/users/${ADMIN}`, admin)).status, 403);
    assert.equal((await call("POST", "/users", admin, { email: "z@nic.in", role: "official" })).status, 201);
    assert.equal((await call("DELETE", `/users/${OFFICIAL}`, admin)).status, 200);
    assert.equal((await call("GET", "/me", official)).status, 403);
    assert.equal((await call("GET", "/me", official)).status, 403);
    assert.equal((await call("POST", "/users", admin, { email: OFFICIAL, role: "official" })).status, 201);
    assert.equal((await call("GET", "/me", official)).status, 200);
    assert.equal((await call("POST", "/users", boss, { email: "q@example.org", role: "blocked" })).status, 400);
  });
});

describe("the database refuses on its own", () => {
  const as = async <T>(email: string, sql: string) => {
    const db = await asAdminApi(pg)();
    try {
      await db.query("begin");
      await db.query("select set_config('app.admin_email', $1, true)", [email]);
      return (await db.query<T>(sql)).rows;
    } finally {
      await db.query("rollback");
      await db.end();
    }
  };
  const READS = ["ops.admin_user", "ops.ingest_run", "ops.audit", "fc.inflow", "ops.admin_forecast_skill",
    "ops.admin_table_health()", "ops.admin_last_writes()", "ops.admin_activity()", "ops.admin_database_info()"];

  it("returns no admin rows for an outsider or with no identity", async () => {
    for (const who of [OUTSIDER, ""]) {
      for (const r of READS) assert.equal((await as(who, `select 1 from ${r}`)).length, 0, `${r} as "${who}"`);
      assert.equal((await as(who, "select id from fc.run")).length, 0);
      await assert.rejects(as(who, "select ops.admin_invite('x@example.org', 'official', null)"), /not an admin/);
    }
    assert.ok((await as(ADMIN, "select 1 from ops.ingest_run")).length > 0);
  });

  it("blocks direct writes, the model state and raw readings even for an admin", async () => {
    for (const sql of ["insert into ops.admin_user values ('x@example.org', 'admin', null, 'x')", "delete from ops.admin_user",
      "insert into ops.audit (actor, action) values ('x', 'y')", "select state from fc.run", "select 1 from obs.reading"]) {
      await assert.rejects(as(ADMIN, sql), /permission denied/, sql);
    }
  });

  it("gives the public API role nothing", async () => {
    await pg.exec("set role rifs_api");
    try {
      await assert.rejects(pg.query("select 1 from ops.admin_user"), /permission denied/);
      await assert.rejects(pg.query("select ops.current_admin()"), /permission denied/);
    } finally {
      await pg.exec("reset role");
    }
  });
});

describe("accuracy", () => {
  it("is perfect for equal series and skips missing pairs", () => {
    const xs = [1, 2, 3, 4, 5];
    const a = accuracy([...xs.map((x) => ({ sim: x, obs: x })), { sim: 9, obs: null }]);
    assert.deepEqual([a.n, a.rmse, a.pbias_pct, a.nse], [5, 0, 0, 1]);
    assert.ok(Math.abs(a.kge! - 1) < 1e-12);
  });
  it("has no NSE or KGE when the observation never changes", () => {
    const a = accuracy(Array.from({ length: 6 }, (_, i) => ({ sim: i, obs: 2 })));
    assert.equal(a.nse, null);
    assert.equal(a.kge, null);
  });
});
