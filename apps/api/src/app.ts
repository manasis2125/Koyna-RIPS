import type { ReservoirCurves } from "@koyna/hydrology";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { reservoirRoutes } from "./routes/reservoir.js";

export function createApp(curves: ReservoirCurves, corsOrigin: string) {
  const app = new Hono();
  app.use("/api/*", cors({ origin: corsOrigin }));
  app.use("/api/*", bodyLimit({ maxSize: 5 * 1024 * 1024 }));

  app.get("/api/health", (c) => c.json({ status: "ok" }));
  app.route("/api/reservoir", reservoirRoutes(curves));

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });
  return app;
}
