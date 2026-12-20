/**
 * Cloudflare Worker entry — Koyna RIFS backend.
 * Today: REST API and hourly CWC FFS ingest (cron). Next: inbound webhooks, GitHub workflow triggers.
 */
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import eacCsv from "../../../data/reference/koyna_eac.csv";
import curveCsv from "../../../data/reference/koyna_reservoir_curve.csv";
import pg from "pg";
import { neonAuthVerifier } from "./admin/verify.js";
import { createApp } from "./app.js";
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

let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env, ctx: unknown) {
    // env captured at first fetch: the Hyperdrive string is fixed per deployment.
    app ??= createApp(
      curves,
      env.CORS_ORIGIN ?? "http://localhost:3000",
      connector(env.HD_API),
      env.HD_ADMIN && env.NEON_AUTH_BASE_URL
        ? { getDb: connector(env.HD_ADMIN), verify: neonAuthVerifier(env.NEON_AUTH_BASE_URL) }
        : undefined,
    );
    return app.fetch(request, env, ctx as never);
  },

  scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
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
      })(),
    );
  },
};
