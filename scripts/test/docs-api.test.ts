import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { openApiToMarkdown, type OpenApiDoc } from "../docs-api.js";

const real = JSON.parse(readFileSync(new URL("../../apps/api/openapi.json", import.meta.url), "utf8")) as OpenApiDoc;

const tiny: OpenApiDoc = {
  openapi: "3.1.0",
  info: { title: "T", version: "1.0.0", description: "About." },
  servers: [{ url: "https://x.test/api/v1" }],
  paths: {
    "/a": {
      get: {
        summary: "Get A",
        description: "Returns A.",
        parameters: [{ name: "day", in: "query", required: true, description: "The day.", schema: { type: "string", format: "date" } }],
        responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/A" } } } } },
      },
    },
  },
  components: { schemas: { A: { type: "object", required: ["v"], properties: { v: { type: ["number", "null"], description: "Value, m." } } } } },
};

describe("OpenAPI to Markdown", () => {
  it("documents every path of the real API", () => {
    const md = openApiToMarkdown(real);
    for (const p of Object.keys(real.paths)) assert.ok(md.includes(`### \`GET ${p}\``), p);
    assert.ok(md.includes("https://koyna-rifs-edge.koyna-api.workers.dev/api/v1"));
  });

  it("writes a parameter row, a response row and a schema row", () => {
    const md = openApiToMarkdown(tiny);
    assert.ok(md.includes("| `day` | query | yes | string (date) | The day. |"), md);
    assert.ok(md.includes("| 200 | OK | [`A`](#schema-a) |"), md);
    assert.ok(md.includes("| `v` | number \\| null | yes | Value, m. |"), md);
  });

  it("escapes pipes in descriptions so tables stay intact", () => {
    const doc = structuredClone(tiny);
    doc.paths["/a"].get!.parameters![0].description = "a | b";
    assert.ok(openApiToMarkdown(doc).includes("a \\| b"));
  });
});
