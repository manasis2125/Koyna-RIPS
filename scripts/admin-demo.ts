/**
 * The admin area on this computer, without Google, Neon or Cloudflare:  npm run dev:admin
 *
 * Starts an in-process Postgres with the real migrations and MADE-UP data, the real API code on it, a stand-in for
 * Neon Auth, and the web app. It binds to this computer only and shares nothing with the live system: the Worker and
 * the web app never import this file.
 *
 * Who is on the list comes from data/private/admin-people.json when it exists (git-ignored: real email addresses never
 * go into this public repository). `npm run dev:admin -- --google` signs in with real Google through the Neon Auth
 * address in that file; the database stays the local made-up one.
 */
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { neonAuthVerifier } from "../apps/api/src/admin/verify.js";
import { createApp } from "../apps/api/src/app.js";
import { adminDatabase, asAdminApi } from "../apps/api/test/admin-db.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const WEB = Number(process.env.PORT ?? 3000), API = 8799, AUTH = 4999, HOST = "127.0.0.1";
interface Person { email: string; role: "system_admin" | "admin" | "official"; name: string }
const PRIVATE = path.join(ROOT, "data/private/admin-people.json");
const local: { neonAuthUrl?: string; people: Person[] } = existsSync(PRIVATE) ? JSON.parse(readFileSync(PRIVATE, "utf8")) : {
  people: [{ email: "system.admin@example.org", role: "system_admin", name: "Example System Admin" }, { email: "admin@example.org", role: "admin", name: "Example Admin" }],
};
const GOOGLE = process.argv.includes("--google");
if (GOOGLE && !local.neonAuthUrl) throw new Error("--google needs neonAuthUrl in data/private/admin-people.json");
const AUTH_URL = GOOGLE ? local.neonAuthUrl! : `http://localhost:${AUTH}/neondb/auth`;
const SIGN_INS = [...local.people.map((p) => ({ email: p.email, what: `${p.name} (${p.role.replace("_", " ")}, ${p.email})` })),
  { email: "example.officer@cwc.gov.in", what: "A made-up CWC official (read only)" }, { email: "outsider@example.org", what: "Someone who was not invited" }];

// ------------------------------------------------------------------ database with made-up data
const pg = await adminDatabase();
await pg.exec(`
insert into ops.ingest_run (source, started_at, finished_at, status, error, counts)
  select 'cwc-ffs', now() - (g || ' hours')::interval - interval '20 minutes', now() - (g || ' hours')::interval - interval '20 minutes' + interval '9 seconds',
         case when g % 23 = 7 then 'failed' else 'ok' end, case when g % 23 = 7 then 'HHS: HTTP 522' end,
         '{"fetched": 60, "inserted": 5, "unchanged": 55, "skipped": 0, "days": ["x"]}'
    from generate_series(0, 200) g;
-- the lake: 60 days up to today
insert into obs.reading (station_id, code, obs_time, value)
  select '032-UKDPUNE', c, d, case c when 'HHS' then 640 + 6 * sin(n / 14.0) + n * 0.12 when 'FIN' then 260 + 160 * sin(n / 5.0) + n else 90 + 20 * sin(n / 9.0) end
    from (select n, date_trunc('day', now()) - ((60 - n) || ' days')::interval + interval '2 hours 30 minutes' as d from generate_series(0, 60) n) t,
         unnest(array['HHS', 'FIN', 'FOL']) c
   where n % 17 <> 9 and d < now();
insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, inputs)
  select 'ecmwf_ifs025', least(d + interval '8 hours 40 minutes', now() - interval '3 hours'), 'fc-1.0',
         case when n = 44 then 'failed' else 'ok' end, d,
         case when n = 44 then '{"error_tag": "http_503"}'::jsonb else '{"flags": ["provisional_forcing"], "hhs_m": 644.1, "cold_start": false}' end
    from (select n, date_trunc('day', now()) - ((60 - n) || ' days')::interval as d from generate_series(8, 60) n) t;
insert into fc.inflow (run_id, valid_time, quantile_pct, value_cumecs)
  select r.id, r.model_run_utc + (l + 1 || ' days')::interval + interval '2 hours 30 minutes', q,
         (260 + 160 * sin((extract(epoch from r.model_run_utc - date_trunc('day', now())) / 86400 + 61 + l) / 5.0) + r.id + 35 * sin(r.id * 1.7 + l) * (l + 1) / 2) * case q when 10 then 0.56 when 90 then 2.2 else 1 end
    from fc.run r, generate_series(0, 3) l, unnest(array[-1, 10, 90]) q where r.status = 'ok';
insert into fc.level (run_id, valid_time, quantile_pct, release_plan, level_m, storage_mcm)
  select r.id, r.model_run_utc + (l + 1 || ' days')::interval + interval '2 hours 30 minutes', -1, p,
         640 + 6 * sin((r.id + 8 + l) / 14.0) + (r.id + 8 + l) * 0.12 + 0.15 * sin(r.id * 2.1) * (l + 1), 1500 + r.id * 4
    from fc.run r, generate_series(0, 3) l, unnest(array['current_release', 'no_spill']) p where r.status = 'ok';
insert into fc.rain (run_id, subbasin, valid_time, quantile_pct, value_mm)
  select r.id, 'catchment', r.model_run_utc + (l + 1 || ' days')::interval + interval '2 hours 30 minutes', -1, 20 + 15 * sin(r.id + l)
    from fc.run r, generate_series(0, 3) l where r.status = 'ok';
insert into ops.run_step (process, run_key, run_id, step, status, started_at, finished_at, detail)
  select 'forecast', '00000000-0000-4000-8000-00000000000f', (select max(id) from fc.run), step, 'ok',
         now() - interval '3 hours' + (s0 || ' seconds')::interval, now() - interval '3 hours' + (s1 || ' seconds')::interval, detail::jsonb
    from (values ('Find weather run', 0, 0.8, '{"weather_run": "today 00 UTC"}'), ('Read lake level', 0.8, 1.1, '{"level_m": 646.2}'),
                 ('Warm up GR4J', 1.1, 5.9, '{"cold_start": false, "provisional_days": 2}'), ('Fetch forecast rain', 5.9, 12.3, '{"rain_mm": [12.1, 18.4, 9.7, 4.2]}'),
                 ('Run GR4J', 12.3, 12.5, '{"corrected_rain_mm": [19.9, 31.4, 17.3, 7.1], "inflow_cumecs": [311.2, 402.8, 365.1, 288.4]}'),
                 ('Route the lake', 12.5, 12.9, '{"scenarios": ["current_release", "no_spill"]}'), ('Lake evaporation', 12.9, 14.6, null),
                 ('Save results', 14.6, 15.7, '{"rain_rows": 80, "inflow_rows": 4, "level_rows": 8}')) v(step, s0, s1, detail);
insert into ops.run_step (process, run_key, run_id, step, status, started_at, finished_at, detail)
  select 'ingest', '00000000-0000-4000-8000-00000000000a', 1, step, 'ok', now() - interval '20 minutes' + (n || ' seconds')::interval,
         now() - interval '20 minutes' + (n + 1.4 || ' seconds')::interval, detail::jsonb
    from (values ('CWC HHS', 0, '{"fetched": 10, "new": 1}'), ('CWC FIN', 2, '{"fetched": 10, "new": 1}'), ('CWC FOL', 4, '{"fetched": 10, "new": 1}'),
                 ('CWC STR', 6, '{"fetched": 10, "new": 1}'), ('Derive inflow', 8, '{"days": 10}')) v(step, n, detail);
insert into ops.api_minute
  select date_trunc('minute', now()) - (g * 7 || ' minutes')::interval, 'GET', r, case when g % 41 = 5 and r like '%latest' then 500 else 200 end,
         (2 + 3 * (1 + sin(g / 16.0)))::int, (2 + 3 * (1 + sin(g / 16.0)))::int * ms, ms * 2.4
    from generate_series(1, 200) g, (values ('/api/v1/reservoir/latest', 84), ('/api/v1/forecast/latest', 112), ('/api/v1/reservoir/daily', 210)) v(r, ms);
analyze;
`);

for (const p of local.people) {
  await pg.query("insert into ops.admin_user (email, role, name, invited_by) values (lower($1), $2, $3, 'operator')", [p.email, p.role, p.name]);
}

// PGlite is one connection: requests take turns.
let turn: Promise<unknown> = Promise.resolve();
const take = async <T extends { query: unknown; end?: () => Promise<void> }>(open: () => Promise<T>) => {
  let free!: () => void;
  const before = turn;
  turn = new Promise<void>((r) => (free = r));
  await before;
  const db = await open();
  return { query: db.query, end: async () => { await db.end?.(); free(); } } as T & { end(): Promise<void> };
};
const adminDb = () => take(asAdminApi(pg));
/** The public routes close their connection themselves, like on the Worker. */
const publicDb = () => take(async () => ({ query: async (sql: string, params?: unknown[]) => ({ rows: (await pg.query(sql, params as never)).rows }) }) as never);

/** One statement as the database owner, in turn like everything else. */
async function asOwner<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> {
  const db = await publicDb() as { query: (s: string, p?: unknown[]) => Promise<{ rows: T[] }>; end: () => Promise<void> };
  try { return await db.query(sql, params); } finally { await db.end(); }
}

// ------------------------------------------------------------------ the real API code
const csv = (f: string) => EacCurve.fromCsv(readFileSync(path.join(ROOT, "data/reference", f), "utf8"), f);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const app = createApp(
  buildReservoirCurves(csv("koyna_eac.csv"), csv("koyna_reservoir_curve.csv")), "*", publicDb as never,
  {
    getDb: adminDb as never, verify: neonAuthVerifier(AUTH_URL),
    checks: [{ name: "CWC FFS through the relay", what: "Stand-in, always slow", run: async () => { await wait(900); } },
      { name: "Open-Meteo", what: "Stand-in, always down", run: async () => { await wait(300); throw new Error("HTTP 503"); } }],
    actions: {
      ingest: async () => {
        const id = (await asOwner<{ id: number }>("insert into ops.ingest_run (source, status) values ('cwc-ffs', 'running') returning id")).rows[0]!.id;
        const key = crypto.randomUUID();
        for (const step of ["CWC HHS", "CWC FIN", "CWC FOL", "CWC STR", "Derive inflow"]) {
          const s = (await asOwner<{ id: number }>("select ops.step_begin('ingest', $1, $2, $3) as id", [key, id, step])).rows[0]!.id;
          await wait(4000);
          await asOwner("select ops.step_end($1, 'ok', '{\"new\": 0}', null)", [s]);
        }
        await asOwner("update ops.ingest_run set status = 'ok', finished_at = now(), counts = '{\"inserted\": 0}' where id = $1", [id]);
      },
    },
  },
  (r, waitUntil) => waitUntil((async () => {
    const db = await adminDb();
    try { await db.query("select ops.record_api_request($1, $2, $3, $4)", [r.method, r.route, r.status, r.ms]); } finally { await db.end(); }
  })().catch((e) => console.error("count", e))),
);

async function body(req: IncomingMessage) {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return Buffer.concat(parts);
}
createServer(async (req, res) => {
  const plain = ["GET", "HEAD"].includes(req.method!);
  const r = await app.fetch(
    new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as never, body: plain ? undefined : await body(req) }),
    {}, { waitUntil: (p: Promise<unknown>) => { void p; }, passThroughOnException() {} } as never,
  );
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}).listen(API, HOST);

// ------------------------------------------------------------------ stand-in for Neon Auth
const keys = await generateKeyPair("EdDSA", { extractable: true });
const jwk = { ...(await exportJWK(keys.publicKey)), kid: "local", alg: "EdDSA" };
const sessions = new Map<string, string>();
const COOKIE = "__Secure-neon-auth", FLAGS = "Path=/; HttpOnly; Secure; SameSite=Lax";
const session = (token: string, email: string) => {
  const now = new Date();
  return {
    session: { id: token, token, userId: email, expiresAt: new Date(now.getTime() + 864e5), createdAt: now, updatedAt: now },
    user: { id: email, email, emailVerified: true, name: email, createdAt: now, updatedAt: now },
  };
};
async function auth(req: IncomingMessage, res: ServerResponse) {
  const u = new URL(req.url!, AUTH_URL), route = u.pathname.replace("/neondb/auth", "");
  const json = (b: unknown, status = 200, h = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...h }).end(JSON.stringify(b)); };
  const token = new RegExp(`${COOKIE}\\.session_token=([^;]+)`).exec(req.headers.cookie ?? "")?.[1] ?? "";
  const email = sessions.get(token);
  switch (route) {
    case "/.well-known/jwks.json": return json({ keys: [jwk] });
    case "/sign-in/social": {
      const back = String(JSON.parse((await body(req)).toString()).callbackURL);
      return json({ url: `http://localhost:${AUTH}/pick?back=${encodeURIComponent(back)}`, redirect: true }, 200, { "Set-Cookie": `${COOKIE}.session_challenge=x; ${FLAGS}` });
    }
    case "/pick": {
      const back = new URL(u.searchParams.get("back") ?? "/admin", `http://localhost:${WEB}`);
      const link = (e: string, what: string) => {
        back.searchParams.set("neon_auth_session_verifier", e);
        return `<p><a href="${back.href.replaceAll("&", "&amp;")}">${what}</a></p>`;
      };
      return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(
        `<!doctype html><title>Local test sign-in</title><body style="font:18px sans-serif;max-width:32rem;margin:4rem auto"><h1>Local test sign-in</h1><p>This stands in for Google on this computer. No password is asked.</p>${SIGN_INS.map((s) => link(s.email, s.what)).join("")}`);
    }
    case "/get-session": {
      const who = u.searchParams.get("neon_auth_session_verifier");
      if (!who || !SIGN_INS.some((s) => s.email === who)) return json(email ? session(token, email) : null);
      const t = randomBytes(16).toString("hex");
      sessions.set(t, who);
      return json(session(t, who), 200, { "Set-Cookie": `${COOKIE}.session_token=${t}; ${FLAGS}; Max-Age=86400` });
    }
    case "/token":
      if (!email) return json({ message: "Unauthorized" }, 401);
      return json({ token: await new SignJWT({ email, emailVerified: true }).setProtectedHeader({ alg: "EdDSA", kid: "local" }).setSubject(email)
        .setIssuer(`http://localhost:${AUTH}`).setAudience(`http://localhost:${AUTH}`).setIssuedAt().setExpirationTime("15m").sign(keys.privateKey) });
    case "/sign-out":
      sessions.delete(token);
      return json({ success: true }, 200, { "Set-Cookie": `${COOKIE}.session_token=; ${FLAGS}; Max-Age=0` });
    default: return json({ message: "not found" }, 404);
  }
}
if (!GOOGLE) createServer((req, res) => void auth(req, res)).listen(AUTH, "localhost");

// ------------------------------------------------------------------ the web app
const web = spawn(process.execPath, [path.join(ROOT, "node_modules/next/dist/bin/next"), "dev", "--webpack", "-p", String(WEB), "-H", "localhost"], {
  cwd: path.join(ROOT, "apps/web"), stdio: "inherit",
  env: {
    ...process.env, API_BASE_URL: `http://${HOST}:${API}`, NEON_AUTH_BASE_URL: AUTH_URL,
    NEON_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"), SITE_PART: "admin", ADMIN_DEMO: "1",
  },
});
console.log(`\nAdmin demo: http://localhost:${WEB}/admin  (made-up data; Ctrl+C stops it)\n`);
web.on("exit", (code) => process.exit(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { web.kill(); process.exit(0); });
