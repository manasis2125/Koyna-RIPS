import { backCalculateInflow, MCM_PER_TMC, type ReservoirCurves } from "@koyna/hydrology";
import { Hono } from "hono";
import { z } from "zod";

const isoTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "must be an ISO 8601 timestamp");

const backcalcBody = z.object({
  expectedIntervalHours: z.number().positive().default(24),
  observations: z.array(z.object({
    time: isoTime,
    levelM: z.number(),
    outflowCumecs: z.number().nonnegative(),
    evaporationMm: z.number().nonnegative().optional(),
  })).min(2).max(20000),
});

const lookupQuery = z.object({ level: z.coerce.number().optional(), capacity: z.coerce.number().optional() })
  .refine((v) => (v.level === undefined) !== (v.capacity === undefined), "give exactly one of level or capacity");

export function reservoirRoutes(curves: ReservoirCurves) {
  const { official, consistent } = curves;

  return new Hono()
    /** Curve metadata. */
    .get("/eac", (c) => c.json({
      rangeM: [official.minElevation, official.maxElevation],
      rows: official.rows.length,
      consistentMaxDeviationMcm: curves.consistentMaxDeviationMcm,
    }))

    /** Lookup by level (?level=655.2) or by storage (?capacity=2300). */
    .get("/eac/lookup", (c) => {
      const q = lookupQuery.safeParse(c.req.query());
      if (!q.success) return c.json({ error: q.error.issues }, 400);
      try {
        const level = q.data.level ?? official.elevationAt(q.data.capacity!);
        const capacity = official.capacityAt(level);
        return c.json({
          levelM: level,
          official: { capacityMcm: capacity, capacityTmc: capacity / MCM_PER_TMC, areaKm2: official.areaAt(level) },
          consistent: { capacityMcm: consistent.capacityAt(level), areaKm2: consistent.areaAt(level) },
        });
      } catch (err) {
        if (err instanceof RangeError) return c.json({ error: err.message }, 422);
        throw err;
      }
    })

    /** Water-balance inflow from a level + release series. */
    .post("/backcalc", async (c) => {
      const raw = await c.req.json().catch(() => null);
      const body = backcalcBody.safeParse(raw);
      if (!body.success) return c.json({ error: body.error.issues }, 400);
      const results = backCalculateInflow(body.data.observations, curves, {
        expectedIntervalHours: body.data.expectedIntervalHours,
      });
      return c.json({ results });
    });
}
