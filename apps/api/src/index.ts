/**
 * Cloudflare Worker entry — Koyna RIFS backend.
 * Today: REST API, hourly CWC FFS ingest, and the forecast and health check starts (cron). Next: inbound webhooks.
 */
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import eacCsv from "../../../data/reference/koyna_eac.csv";
import curveCsv from "../../../data/reference/koyna_reservoir_curve.csv";
import pg from "pg";
import { githubWorkflow, type OutsideCheck } from "./admin/control.js";
import { neonAuthVerifier } from "./admin/verify.js";
import { createApp, type RecordRequest } from "./app.js";
import { safeErrorTag } from "@koyna/ingest";
import { relayFetcher } from "@koyna/sources";
import { FORECAST_START_HOURS_UTC, HEALTH_CHECK_HOURS_UTC, runScheduledIngest, startIfDue } from "./cron.js";

/** Minimal Workers runtime shapes (no @cloudflare/workers-types dependency). */
interface Hyperdrive {
  connectionString: string;
}
interface ScheduledEvent {
  cron: string;
  /** The planned time in ms, not the time the run really began. */
  scheduledTime: number;
}
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface Env {
  CORS_ORIGIN?: string;
  HD_INGEST: Hyperdrive;
  HD_API: Hyperdrive;
  /** rifs_admin_api login, caching off. The admin API stays closed (404) until this and NEON_AUTH_BASE_URL are set. */
  HD_ADMIN?: Hyperdrive;
  NEON_AUTH_BASE_URL?: string;
  /** CWC refuses Cloudflare servers, so readings come through apps/relay (Vercel, Mumbai). */
  CWC_RELAY_URL?: string;
  /** Worker secret; the same value is set on the relay. */
  CWC_RELAY_SECRET?: string;
  /** "owner/name"; with the secret below the hourly job can start the GitHub workflows, and an admin the forecast. */
  GITHUB_REPO?: string;
  GITHUB_DISPATCH_TOKEN?: string;
}

const curves = buildReservoirCurves(
  EacCurve.fromCsv(eacCsv, "Koyna EAC"),
  EacCurve.fromCsv(curveCsv, "Koyna reservoir curve (mass-consistent)"),
);
/** Opens one connection per request. */
const connector = (hd: Hyperdrive) => async () => {
  const client = new pg.Client({ connectionString: hd.connectionString });
  try {
    await client.connect();
  } catch (e) {
    // Release the socket before rethrowing; onError logs the tag only.
    await client.end().catch(() => undefined);
    throw e;
  }
  return client;
};

async function ingest(env: Env) {
  const client = new pg.Client({ connectionString: env.HD_INGEST.connectionString });
  try {
    await client.connect();
    const { status, counts } = await runScheduledIngest(
      client, curves, new Date(), relayFetcher(env.CWC_RELAY_URL, env.CWC_RELAY_SECRET),
    );
    console.log(`ffs ingest ${status}`, JSON.stringify(counts));
  } catch (e) {
    // Message only: never log the client or env (connection details).
    console.error("ffs ingest error", safeErrorTag(e));
  } finally {
    await client.end().catch(() => undefined);
  }
}

const workflowStarter = (env: Env, file: string) =>
  env.GITHUB_REPO && env.GITHUB_DISPATCH_TOKEN ? githubWorkflow(env.GITHUB_REPO, env.GITHUB_DISPATCH_TOKEN, file) : undefined;

/** GitHub's own schedule stays as the backup, so a refusal is logged and nothing else. */
async function startWorkflow(name: string, hoursUtc: number[], scheduledAt: Date, start?: () => Promise<void>) {
  try {
    const r = await startIfDue(scheduledAt, hoursUtc, start);
    if (r !== "not_due") console.log(`${name} start ${r}`);
  } catch (e) {
    console.error(`${name} start error`, safeErrorTag(e));
  }
}

/** The services the pipeline cannot work without. */
const outsideChecks = (env: Env): OutsideCheck[] => [
  {
    name: "CWC FFS through the relay", what: "Lake level of the last two days",
    run: async () => {
      const since = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
      await relayFetcher(env.CWC_RELAY_URL, env.CWC_RELAY_SECRET)("HHS", { since, timeoutMs: 15_000 });
    },
  },
  {
    name: "Open-Meteo", what: "Newest ECMWF run",
    run: async () => {
      const r = await fetch("https://api.open-meteo.com/data/ecmwf_ifs025/static/meta.json", { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
  },
];

/** Counts requests in ops.api_minute after the answer has gone out. A failure is dropped: counting must not matter. */
const recorder = (hd: Hyperdrive): RecordRequest => (r, waitUntil) => waitUntil((async () => {
  const client = await connector(hd)();
  try {
    await client.query("select ops.record_api_request($1, $2, $3, $4)", [r.method, r.route, r.status, r.ms]);
  } finally {
    await client.end().catch(() => undefined);
  }
})().catch(() => undefined));

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const forecast = workflowStarter(env, "forecast.yml");
    // env captured at first fetch: the Hyperdrive string is fixed per deployment.
    app ??= createApp(
      curves,
      env.CORS_ORIGIN ?? "http://localhost:3000",
      connector(env.HD_API),
      env.HD_ADMIN && env.NEON_AUTH_BASE_URL
        ? {
          getDb: connector(env.HD_ADMIN), verify: neonAuthVerifier(env.NEON_AUTH_BASE_URL), checks: outsideChecks(env),
          actions: {
            ingest: () => ingest(env),
            forecast: forecast && ((force) => forecast({ force: String(force) })),
          },
        }
        : undefined,
      env.HD_ADMIN ? recorder(env.HD_ADMIN) : undefined,
    );
    return app.fetch(request, env, ctx as never);
  },

  scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    // The ingest goes first and never throws: the forecast starts from the newest lake level.
    const at = new Date(event.scheduledTime);
    ctx.waitUntil(ingest(env).then(() => Promise.all([
      startWorkflow("forecast", FORECAST_START_HOURS_UTC, at, workflowStarter(env, "forecast.yml")),
      startWorkflow("health check", HEALTH_CHECK_HOURS_UTC, at, workflowStarter(env, "health.yml")),
    ])));
  },
};
