import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { buildOpenApi } from "../src/openapi.js";

const csvPath = path.resolve(import.meta.dirname, "../../../data/reference/koyna_eac.csv");
const curves = buildReservoirCurves(EacCurve.fromCsv(readFileSync(csvPath, "utf8"), "Koyna EAC"));

describe("OpenAPI document", () => {
  it("is 3.1 and documents every route the Worker serves", () => {
    const spec = buildOpenApi({ version: "1.2.3" });
    assert.equal(spec.openapi, "3.1.0");
    assert.equal(spec.info.version, "1.2.3");
    assert.deepEqual(Object.keys(spec.paths).sort(), [
      "/api/health",
      "/api/metrics",
      "/api/reservoir/backcalc",
      "/api/reservoir/eac",
      "/api/reservoir/eac/lookup",
    ]);
  });

  it("derives the request body from the schema the route validates with", () => {
    const spec = buildOpenApi({ version: "dev" });
    const schema = spec.paths["/api/reservoir/backcalc"].post.requestBody.content["application/json"].schema as {
      type: string;
      required?: string[];
      properties: Record<string, { minItems?: number; maxItems?: number }>;
    };
    assert.equal(schema.type, "object");
    assert.ok(schema.required?.includes("observations"));
    assert.equal(schema.properties.observations!.minItems, 2);
    assert.equal(schema.properties.observations!.maxItems, 20000);
  });

  it("omits servers when no base URL is known and includes it when one is", () => {
    assert.equal("servers" in buildOpenApi({ version: "dev" }), false);
    const withUrl = buildOpenApi({ version: "dev", baseUrl: "https://api.example.org" });
    assert.deepEqual(withUrl.servers, [{ url: "https://api.example.org" }]);
  });

  it("is served at /api/openapi.json", async () => {
    const app = createApp(curves, "*", { build: { version: "9.9.9" } });
    const r = await app.request("/api/openapi.json");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /application\/json/);
    const body = (await r.json()) as { openapi: string; info: { version: string } };
    assert.equal(body.openapi, "3.1.0");
    assert.equal(body.info.version, "9.9.9");
  });
});
