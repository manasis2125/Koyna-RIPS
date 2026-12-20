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
  ["GET", "/data"], ["GET", "/database"], ["GET", "/users"], ["POST", "/users"], ["DELETE", `/users/${OUTSIDER}`],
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
    insert into ops.admin_user (email, invited_by) values ('${ADMIN}', 'operator');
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
    assert.equal((await call("POST", "/users", t, { email: "nonsense" })).status, 400);
    assert.equal((await call("POST", "/users", t, { email: " Guest@Example.org " })).status, 201);
    assert.equal((await call("POST", "/users", t, { email: "guest@example.org" })).status, 409);
    assert.equal((await call("GET", "/me", guest)).status, 200);
    assert.equal((await call("DELETE", "/users/guest%40example.org", t)).status, 200);
    assert.equal((await call("GET", "/me", guest)).status, 403);
    assert.equal((await call("DELETE", "/users/guest%40example.org", t)).status, 404);
    const { body } = await call("GET", "/users", t);
    assert.deepEqual(body.data.users.map((u: any) => u.email), [ADMIN]);
    assert.deepEqual(body.data.audit.map((a: any) => [a.actor, a.action, a.target]),
      [[ADMIN, "admin.remove", "guest@example.org"], [ADMIN, "admin.invite", "guest@example.org"]]);
  });

  it("an admin cannot remove themself, so one admin always remains", async () => {
    assert.equal((await call("DELETE", `/users/${ADMIN}`, await token(ADMIN))).status, 409);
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
      await assert.rejects(as(who, "select ops.admin_invite('x@example.org')"), /not an admin/);
    }
    assert.ok((await as(ADMIN, "select 1 from ops.ingest_run")).length > 0);
  });

  it("blocks direct writes, the model state and raw readings even for an admin", async () => {
    for (const sql of ["insert into ops.admin_user values ('x@example.org', 'x')", "delete from ops.admin_user",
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
