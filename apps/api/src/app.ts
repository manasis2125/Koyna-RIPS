import type { ReservoirCurves } from "@koyna/hydrology";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { safeErrorTag } from "@koyna/ingest";
import { adminRoutes, type AdminDeps } from "./routes/admin.js";
import { forecastRoutes } from "./routes/forecast.js";
import { reservoirRoutes } from "./routes/reservoir.js";
import { v1Routes, type GetDb } from "./routes/v1.js";

export function createApp(curves: ReservoirCurves, corsOrigin: string, getDb?: GetDb, admin?: AdminDeps) {
  const app = new Hono();
  app.use("/api/*", cors({ origin: corsOrigin }));
  app.use("/api/*", bodyLimit({ maxSize: 5 * 1024 * 1024 }));

  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.route("/api/reservoir", reservoirRoutes(curves));
  if (getDb) {
    app.route("/api/v1", v1Routes(getDb));
    app.route("/api/v1/forecast", forecastRoutes(getDb));
  }

  // Not mounted (404) until the Worker has both the auth address and the admin database login.
  if (admin) app.route("/api/v1/admin", adminRoutes(admin));

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    // Tag only: raw pg errors can carry connection details.
    console.error("api error", safeErrorTag(err));
    c.header("Cache-Control", "no-store");
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
