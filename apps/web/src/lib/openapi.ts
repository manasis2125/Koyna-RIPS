/** The API page is drawn from the same OpenAPI file the Worker serves and is tested against: apps/api/openapi.json. */
import spec from "../../../api/openapi.json";
import type { Param } from "./openapi-client.js";
import { SITE } from "./site.js";

interface Schema {
  $ref?: string;
  type?: string | string[];
  format?: string;
  description?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  oneOf?: Schema[];
}
export interface Field { name: string; type: string; text: string; depth: number }
export interface Endpoint { path: string; id: string; group: string; title: string; text: string; params: Param[]; fields: Field[] }

export { spec };
const V1 = "/api/v1";
export const apiUrl = (path: string, query = "") => `${SITE.publicApiUrl}${V1}${path}${query}`;

const schemas = spec.components.schemas as unknown as Record<string, Schema>;
/** Follow a $ref, and the non-null side of a "thing or null". */
function resolve(s: Schema): { schema: Schema; nullable: boolean } {
  const some = s.oneOf?.find((o) => o.type !== "null");
  const target = some ?? s;
  return { schema: target.$ref ? schemas[target.$ref.split("/").at(-1)!]! : target, nullable: some !== undefined };
}

function typeName(s0: Schema): string {
  const { schema: s, nullable } = resolve(s0);
  const types = [s.type ?? "object"].flat();
  const base = types.filter((t) => t !== "null").map((t) => (t === "array" ? `list of ${resolve(s.items!).schema.type ?? "object"}s` : s.format ?? t)).join(" or ");
  return nullable || types.includes("null") ? `${base} or null` : base;
}

/** The spec marks names with backticks (Markdown); the page shows plain text. */
const plain = (s: string) => s.replaceAll("`", "");

/** Every field below a schema, parents before children, lists and objects opened up. */
export function fieldsOf(s0: Schema, depth = 0): Field[] {
  let { schema: s } = resolve(s0);
  if (s.type === "array") s = resolve(s.items!).schema;
  return Object.entries(s.properties ?? {}).flatMap(([name, child]) => [
    { name, type: typeName(child), text: plain(child.description ?? resolve(child).schema.description ?? ""), depth },
    ...fieldsOf(child, depth + 1),
  ]);
}

export const ENDPOINTS: Endpoint[] = Object.entries(spec.paths).map(([path, { get }]) => ({
  path, id: get.operationId, group: get.tags[0]!, title: get.summary, text: plain(get.description),
  params: ("parameters" in get ? get.parameters : []).map((p) => ({ name: p.name, text: p.description })),
  fields: fieldsOf((get.responses["200"].content["application/json"].schema as unknown as Schema).properties!.data!),
}));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The API path and query for a "Run" request, or null if it is not one of the documented endpoints. */
export function liveTarget(segments: readonly string[], query: URLSearchParams): string | null {
  const e = ENDPOINTS.find((x) => x.path === `/${segments.join("/")}`);
  if (!e) return null;
  const q = new URLSearchParams();
  for (const { name } of e.params) {
    const v = query.get(name);
    if (v && DAY.test(v)) q.set(name, v);
  }
  return `${V1}${e.path}${q.size ? `?${q}` : ""}`;
}

/** Days asked for when a daily list is run without dates: enough to read, small enough to load on a phone. */
export const EXAMPLE_DAYS = 5;
/** Longer field lists start closed. */
export const OPEN_FIELDS = 10;
export const OTHER_ENDPOINTS = [
  { path: "/api/reservoir/eac/lookup?level=655.2", text: "Storage and lake area at a water level." },
  { path: "/api/health", text: "Whether the service is up." },
] as const;
