/**
 * In-process Postgres (PGlite) with the real migration files, so admin access is tested against the real policies.
 * PostGIS is not available there: the geography columns, which no admin query reads, become text.
 */
import { PGlite } from "@electric-sql/pglite";
import type { Db } from "@koyna/ingest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../packages/db/migrations");
const PENDING = path.join(MIGRATIONS, "pending/admin_access.sql");

export async function adminDatabase(): Promise<PGlite> {
  const pg = new PGlite();
  const dir = path.join(MIGRATIONS, "sql");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync(path.join(dir, f), "utf8")
      .replace(/create extension if not exists postgis;/, "")
      .replace(/geography\([^)]*\)/g, "text"));
    if (f.startsWith("0001")) {
      await pg.exec("create table ops.alembic_version (version_num varchar(32)); insert into ops.alembic_version values ('test')");
    }
  }
  await pg.exec(readFileSync(PENDING, "utf8"));
  return pg;
}

/** Connections that act as the admin API's login role, like the Worker's. */
export const asAdminApi = (pg: PGlite) => async (): Promise<Db & { end(): Promise<void> }> => {
  await pg.exec("set role rifs_admin_api");
  return {
    query: async (sql: string, params?: unknown[]) => ({ rows: (await pg.query(sql, params as never)).rows }) as never,
    end: async () => { await pg.exec("reset role"); },
  };
};
