import type { KoynaSnapshot, Metric } from "@koyna/observability";
import { buildKoynaMetrics, PROMETHEUS_CONTENT_TYPE, renderPrometheus } from "@koyna/observability";
import type { ReservoirCurves } from "@koyna/hydrology";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { buildOpenApi } from "./openapi.js";
import { reservoirRoutes } from "./routes/reservoir.js";

export interface AppOptions {
  /** Build identity exposed as `koyna_build_info`. */
  build?: { version: string; commit?: string };
  /**
   * Database-backed part of the metric set. Omitted (or returning `{}`) when no database is configured;
   * a thrown error degrades to `koyna_metrics_snapshot_error` instead of failing the scrape.
   */
  snapshot?: () => Promise<Partial<Omit<KoynaSnapshot, "build" | "now">>> | Partial<Omit<KoynaSnapshot, "build" | "now">>;
}

const snapshotError: Metric = {
  name: "koyna_metrics_snapshot_error",
  type: "gauge",
  help: "1 when the database snapshot for this scrape failed; metrics are otherwise incomplete.",
  samples: [{ value: 1 }],
};

export function createApp(curves: ReservoirCurves, corsOrigin: string, options: AppOptions = {}) {
  const app = new Hono();
  app.use("/api/*", cors({ origin: corsOrigin }));
  app.use("/api/*", bodyLimit({ maxSize: 5 * 1024 * 1024 }));

  app.get("/api/health", (c) => c.json({ status: "ok" }));

  /** Machine-readable contract, generated from the same zod schemas the routes validate with. */
  app.get("/api/openapi.json", (c) =>
    c.json(buildOpenApi({ version: options.build?.version ?? "dev" }), 200, {
      "cache-control": "public, max-age=300",
    }),
  );

  /** Prometheus scrape endpoint. Public by design: it exposes freshness, not data or credentials. */
  app.get("/api/metrics", async (c) => {
    let extra: Partial<Omit<KoynaSnapshot, "build" | "now">> = {};
    let failed = false;
    try {
      extra = (await options.snapshot?.()) ?? {};
    } catch {
      failed = true;
    }
    const metrics = buildKoynaMetrics({
      ...extra,
      build: options.build ?? { version: "dev" },
      now: new Date(),
    });
    if (failed) metrics.push(snapshotError);
    return c.body(renderPrometheus(metrics), 200, {
      "content-type": PROMETHEUS_CONTENT_TYPE,
      "cache-control": "no-store",
    });
  });

  app.route("/api/reservoir", reservoirRoutes(curves));

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
