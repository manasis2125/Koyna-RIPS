/**
 * OpenAPI 3.1 document, generated from the same zod schemas the routes validate with.
 *
 * Why generate instead of hand-writing `docs/openapi.yaml`: a hand-written spec drifts the first time a
 * field changes, and the drift is invisible until someone builds against it. The API page on the public
 * site is also hand-written prose; this endpoint is the machine-readable truth it points at.
 *
 * Responses are described by hand (they are plain JSON objects assembled in the handlers). Request
 * bodies and parameters are generated, because those are the parts that actually change.
 */
import { z } from "zod";
import { backcalcBody, lookupQuery } from "./schemas.js";

export interface OpenApiOptions {
  /** Build version, e.g. "0.1.0" or "dev". */
  version: string;
  /** Absolute base URL, when known. Omitted locally so the spec stays host-agnostic. */
  baseUrl?: string;
}

const json = (schema: unknown) => ({ "application/json": { schema } });

const errorResponse = (description: string) => ({
  description,
  content: json({
    type: "object",
    required: ["error"],
    properties: {
      error: {
        description: "A message string, or the list of zod issues for a validation failure.",
        oneOf: [{ type: "string" }, { type: "array", items: { type: "object" } }],
      },
    },
  }),
});

const ok = (description: string, schema: unknown) => ({ description, content: json(schema) });

export function buildOpenApi({ version, baseUrl }: OpenApiOptions) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Koyna RIFS API",
      version,
      summary: "Read-only reservoir curves and water-balance inflow for Koyna (Shivsagar) Dam.",
      description:
        "Independent academic project. Values are measured (CWC), derived (this project) or forecast (model); " +
        "they are never merged into one field. Forecasts are not official warnings. No key is required; please " +
        "cache responses and be considerate.",
      license: { name: "Academic use with attribution" },
    },
    ...(baseUrl ? { servers: [{ url: baseUrl }] } : {}),
    paths: {
      "/api/health": {
        get: {
          operationId: "getHealth",
          summary: "Liveness probe",
          responses: {
            "200": ok("Service is up.", {
              type: "object",
              required: ["status"],
              properties: { status: { const: "ok" } },
            }),
          },
        },
      },
      "/api/metrics": {
        get: {
          operationId: "getMetrics",
          summary: "Prometheus scrape",
          description:
            "Prometheus text exposition 0.0.4. Exposes freshness and run status only: no reservoir values, no " +
            "credentials, no client IP addresses.",
          responses: {
            "200": {
              description: "Prometheus text format.",
              content: { "text/plain; version=0.0.4": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/api/reservoir/eac": {
        get: {
          operationId: "getCurveMetadata",
          summary: "Curve metadata",
          description: "Elevation range, row count and the largest mass-balance deviation between curves.",
          responses: {
            "200": ok("Curve metadata.", {
              type: "object",
              required: ["rangeM", "rows", "consistentMaxDeviationMcm"],
              properties: {
                rangeM: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
                rows: { type: "integer" },
                consistentMaxDeviationMcm: {
                  type: "number",
                  description: "Largest |official − mass-consistent| storage difference, in MCM.",
                },
              },
            }),
          },
        },
      },
      "/api/reservoir/eac/lookup": {
        get: {
          operationId: "lookupCurve",
          summary: "Capacity and area at a level, or the level at a capacity",
          description: "Give exactly one of `level` or `capacity`. Levels outside the fitted curve return 422.",
          parameters: [
            {
              name: "level",
              in: "query",
              required: false,
              schema: { type: "number" },
              description: "Reservoir level in metres.",
            },
            {
              name: "capacity",
              in: "query",
              required: false,
              schema: { type: "number" },
              description: "Storage in MCM.",
            },
          ],
          responses: {
            "200": ok("Both curves at the requested level.", {
              type: "object",
              required: ["levelM", "official", "consistent"],
              properties: {
                levelM: { type: "number" },
                official: {
                  type: "object",
                  required: ["capacityMcm", "capacityTmc", "areaKm2"],
                  properties: {
                    capacityMcm: { type: "number" },
                    capacityTmc: { type: "number" },
                    areaKm2: { type: "number" },
                  },
                },
                consistent: {
                  type: "object",
                  required: ["capacityMcm", "areaKm2"],
                  properties: { capacityMcm: { type: "number" }, areaKm2: { type: "number" } },
                },
              },
            }),
            "400": errorResponse("Neither or both of `level` and `capacity` were given."),
            "422": errorResponse("The level or capacity is outside the fitted curve."),
          },
        },
      },
      "/api/reservoir/backcalc": {
        post: {
          operationId: "backcalcInflow",
          summary: "Water-balance inflow from a level and release series",
          description:
            "Derived, not measured. At least two observations; the series is not interpolated and a step that " +
            "does not close is flagged rather than corrected.",
          requestBody: {
            required: true,
            content: json(z.toJSONSchema(backcalcBody, { io: "input" })),
          },
          responses: {
            "200": ok("One result per interval.", {
              type: "object",
              required: ["results"],
              properties: {
                results: {
                  type: "array",
                  items: {
                    type: "object",
                    required: ["time", "inflowCumecs", "flags"],
                    properties: {
                      time: { type: "string" },
                      inflowCumecs: { type: ["number", "null"] },
                      flags: { type: "array", items: { type: "string" } },
                    },
                  },
                },
              },
            }),
            "400": errorResponse("The body did not match the schema."),
          },
        },
      },
    },
    components: {
      schemas: {
        LookupQuery: z.toJSONSchema(lookupQuery, { io: "input" }),
      },
    },
  };
}
