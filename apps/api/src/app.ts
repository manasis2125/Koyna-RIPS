import type { ReservoirCurves } from "@koyna/hydrology";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { routePath } from "hono/route";
import { safeErrorTag } from "@koyna/ingest";
import { adminRoutes, type AdminDeps } from "./routes/admin.js";
import { forecastRoutes } from "./routes/forecast.js";
import { reservoirRoutes } from "./routes/reservoir.js";
import { v1Routes, type GetDb } from "./routes/v1.js";

/** Told about every finished API request; never sees an address, a header or a query. */
export type RecordRequest = (r: { method: string; route: string; status: number; ms: number }, waitUntil: (p: Promise<unknown>) => void) => void;

export function createApp(curves: ReservoirCurves, corsOrigin: string, getDb?: GetDb, admin?: AdminDeps, record?: RecordRequest) {
  const app = new Hono();
  // The admin health check calls this app itself; those calls are not traffic.
  const own = new WeakSet<Request>();
  if (record) {
    app.use("/api/*", async (c, next) => {
      const t = Date.now();
      await next();
      if (own.has(c.req.raw)) return;
      // The route pattern, not the address asked for: unknown paths all count as one.
      const route = c.res.status === 404 && routePath(c, -1).includes("*") ? "unknown path" : routePath(c, -1);
      record({ method: c.req.method, route, status: c.res.status, ms: Date.now() - t }, (p) => c.executionCtx.waitUntil(p));
    });
  }
  app.use("/api/*", cors({ origin: corsOrigin }));
  app.use("/api/*", bodyLimit({ maxSize: 5 * 1024 * 1024 }));

  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.route("/api/reservoir", reservoirRoutes(curves));
  if (getDb) {
    app.route("/api/v1", v1Routes(getDb));
    app.route("/api/v1/forecast", forecastRoutes(getDb));
  }

  // Not mounted (404) until the Worker has both the auth address and the admin database login.
  if (admin) app.route("/api/v1/admin", adminRoutes(admin, async (path) => {
    const req = new Request(`http://self${path}`);
    own.add(req);
    return app.fetch(req);
  }));

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    // Tag only: raw pg errors can carry connection details.
    console.error("api error", safeErrorTag(err));
    c.header("Cache-Control", "no-store");
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
