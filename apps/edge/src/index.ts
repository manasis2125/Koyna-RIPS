/**
 * Cloudflare Worker entry — Koyna RIFS backend.
 * Today: REST API + Prometheus scrape endpoint. Next: scheduled ingestion (cron), inbound webhooks,
 * GitHub workflow triggers.
 */
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import eacCsv from "../../../data/reference/koyna_eac.csv";
import curveCsv from "../../../data/reference/koyna_reservoir_curve.csv";
import { createApp } from "./app.js";

interface Env {
  CORS_ORIGIN?: string;
  BUILD_VERSION?: string;
  BUILD_COMMIT?: string;
}

const curves = buildReservoirCurves(
  EacCurve.fromCsv(eacCsv, "Koyna EAC"),
  EacCurve.fromCsv(curveCsv, "Koyna reservoir curve (mass-consistent)"),
);
let app: ReturnType<typeof createApp> | undefined;

export default {
  fetch(request: Request, env: Env, ctx: unknown) {
    app ??= createApp(curves, env.CORS_ORIGIN ?? "http://localhost:3000", {
      build: { version: env.BUILD_VERSION ?? "dev", commit: env.BUILD_COMMIT },
    });
    return app.fetch(request, env, ctx as never);
  },
};
