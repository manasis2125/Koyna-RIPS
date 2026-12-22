/**
 * Writes the API reference page of the docs site from apps/api/openapi.json, the one contract the Worker's tests check
 * every answer against. Generated in the docs workflow, never committed, so the page cannot drift from the API.
 * Usage: tsx docs-api.ts <openapi.json> <out.md>
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Schema = { $ref?: string; type?: string | string[]; format?: string; description?: string; items?: Schema; properties?: Record<string, Schema>; required?: string[]; enum?: unknown[] };
type Parameter = { name: string; in: string; required?: boolean; description?: string; schema?: Schema };
type Response = { description: string; content?: Record<string, { schema?: Schema }> };
type Operation = { summary?: string; description?: string; tags?: string[]; parameters?: Parameter[]; responses: Record<string, Response> };
export type OpenApiDoc = {
  openapi: string;
  info: { title: string; version: string; summary?: string; description?: string };
  servers?: { url: string }[];
  paths: Record<string, Partial<Record<"get" | "post" | "put" | "delete", Operation>>>;
  components?: { schemas?: Record<string, Schema> };
};

const cell = (s: string | undefined): string => (s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
const anchor = (name: string): string => `schema-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
const refName = (ref: string): string => ref.split("/").pop() ?? ref;

function typeOf(s: Schema | undefined): string {
  if (!s) return "";
  if (s.$ref) return `[\`${refName(s.$ref)}\`](#${anchor(refName(s.$ref))})`;
  if (s.type === "array" && s.items) return `array of ${typeOf(s.items)}`;
  if (s.type === "object" && s.properties && Object.keys(s.properties).length > 0) {
    return `object (${Object.entries(s.properties).map(([k, v]) => `${k}: ${typeOf(v)}`).join(", ")})`;
  }
  const t = Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "any");
  return s.format ? `${t} (${s.format})` : t;
}

export function openApiToMarkdown(doc: OpenApiDoc): string {
  const out: string[] = [];
  const base = doc.servers?.[0]?.url ?? "";
  out.push(`# API reference`, "");
  out.push(`> Generated from \`apps/api/openapi.json\` (${doc.info.title} ${doc.info.version}, OpenAPI ${doc.openapi}). ` +
    `The live contract is served at \`${base}/openapi.json\`. Forecasts are not official warnings.`, "");
  if (doc.info.description) out.push(doc.info.description, "");
  if (base) out.push(`**Base URL:** \`${base}\``, "");
  out.push(`## Endpoints`, "");
  for (const [p, ops] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(ops)) {
      if (!op) continue;
      out.push(`### \`${method.toUpperCase()} ${p}\``, "");
      if (op.summary) out.push(`**${op.summary}.** ${op.description ?? ""}`.trim(), "");
      if (op.parameters?.length) {
        out.push("| Parameter | In | Required | Type | Description |", "|---|---|---|---|---|");
        for (const q of op.parameters) out.push(`| \`${q.name}\` | ${q.in} | ${q.required ? "yes" : "no"} | ${cell(typeOf(q.schema))} | ${cell(q.description)} |`);
        out.push("");
      }
      out.push("| Status | Meaning | Body |", "|---|---|---|");
      for (const [code, r] of Object.entries(op.responses)) {
        const schema = r.content?.["application/json"]?.schema;
        out.push(`| ${code} | ${cell(r.description)} | ${typeOf(schema)} |`);
      }
      out.push("");
    }
  }
  const schemas = doc.components?.schemas ?? {};
  if (Object.keys(schemas).length) out.push(`## Schemas`, "");
  for (const [name, s] of Object.entries(schemas)) {
    out.push(`### ${name} {#${anchor(name)}}`, "");
    if (s.description) out.push(s.description, "");
    if (s.properties) {
      out.push("| Field | Type | Required | Description |", "|---|---|---|---|");
      for (const [k, v] of Object.entries(s.properties)) {
        out.push(`| \`${k}\` | ${cell(typeOf(v))} | ${s.required?.includes(k) ? "yes" : "no"} | ${cell(v.description)} |`);
      }
      out.push("");
    } else {
      out.push(`Type: ${typeOf(s)}`, "");
    }
  }
  return out.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src, dest] = process.argv.slice(2);
  if (!src || !dest) throw new Error("usage: tsx docs-api.ts <openapi.json> <out.md>");
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, openApiToMarkdown(JSON.parse(readFileSync(src, "utf8")) as OpenApiDoc));
  console.log(`wrote ${dest}`);
}
