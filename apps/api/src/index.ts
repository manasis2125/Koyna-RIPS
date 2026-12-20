/**
 * Cloudflare Worker entry — Koyna RIFS backend.
 * Today: REST API and hourly CWC FFS ingest (cron). Next: inbound webhooks, GitHub workflow triggers.
 */
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import eacCsv from "../../../data/reference/koyna_eac.csv";
import curveCsv from "../../../data/reference/koyna_reservoir_curve.csv";
import pg from "pg";
import { githubForecast, type OutsideCheck } from "./admin/control.js";
import { neonAuthVerifier } from "./admin/verify.js";
import { createApp, type RecordRequest } from "./app.js";
import { safeErrorTag } from "@koyna/ingest";
import { relayFetcher } from "@koyna/sources";
import { runScheduledIngest } from "./cron.js";

/** Minimal Workers runtime shapes (no @cloudflare/workers-types dependency). */
interface Hyperdrive {
  connectionString: string;
}
interface ScheduledEvent {
  cron: string;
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
  /** "owner/name"; with the secret below it lets an admin start the forecast workflow. */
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
            forecast: env.GITHUB_REPO && env.GITHUB_DISPATCH_TOKEN ? githubForecast(env.GITHUB_REPO, env.GITHUB_DISPATCH_TOKEN) : undefined,
          },
        }
        : undefined,
      env.HD_ADMIN ? recorder(env.HD_ADMIN) : undefined,
    );
    return app.fetch(request, env, ctx as never);
  },

  scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(ingest(env));
  },
};
