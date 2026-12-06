/**
 * Request schemas, shared by the routes that validate with them and by the OpenAPI document that
 * describes them. Keeping one definition means the published contract cannot drift from the code that
 * enforces it — the failure mode we care about is a journalist trusting a documented field that the
 * API no longer accepts.
 */
import { z } from "zod";

/** Any string `Date.parse` understands, which is what the hydrology code accepts. */
export const isoTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "must be an ISO 8601 timestamp");

export const backcalcBody = z.object({
  expectedIntervalHours: z.number().positive().default(24),
  observations: z
    .array(
      z.object({
        time: isoTime,
        levelM: z.number(),
        outflowCumecs: z.number().nonnegative(),
        evaporationMm: z.number().nonnegative().optional(),
      }),
    )
    .min(2)
    .max(20000),
});

export const lookupQuery = z
  .object({ level: z.coerce.number().optional(), capacity: z.coerce.number().optional() })
  .refine((v) => (v.level === undefined) !== (v.capacity === undefined), "give exactly one of level or capacity");
