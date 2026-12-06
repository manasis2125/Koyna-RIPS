/**
 * Neon Postgres access for Koyna RIFS.
 *
 * Connection strings come only from the environment (`.env.local` locally, provider secret stores in CI and
 * production) and are never logged. Use the pooled URL for normal queries and the direct URL for migrations.
 */
import pg from "pg";

export type ConnectionKind = "pooled" | "direct";

export function connectionString(kind: ConnectionKind = "pooled"): string {
  const name = kind === "pooled" ? "DATABASE_URL" : "DATABASE_URL_UNPOOLED";
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set (run \`neon env pull\` or load .env.local)`);
  return url;
}

export function createPool(kind: ConnectionKind = "pooled", max = 5): pg.Pool {
  return new pg.Pool({ connectionString: connectionString(kind), max });
}
