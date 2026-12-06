/**
 * Forward-only SQL migration runner. Each file is applied in its own transaction together with its
 * `ops.schema_migrations` row, so a failed file leaves nothing behind. Applied files are immutable:
 * a checksum change is an error, never a silent re-run.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";

export interface MigrationFile { version: string; name: string; sql: string; checksum: string }
export interface AppliedMigration { version: string; checksum: string }

/** Session-level advisory lock key so concurrent runners serialise (arbitrary fixed constant). */
export const MIGRATION_LOCK_KEY = 727_001_001;

const NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

export function readMigrations(dir: string): MigrationFile[] {
  const out = new Map<string, MigrationFile>();
  for (const name of readdirSync(dir)) {
    if (name === ".gitkeep") continue;
    if (!NAME.test(name)) throw new Error(`invalid migration file name: ${name}`);
    const version = name.slice(0, 4);
    if (out.has(version)) throw new Error(`duplicate migration version ${version}: ${out.get(version)!.name} and ${name}`);
    // Normalise CRLF so a Windows checkout does not look like drift.
    const sql = readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n");
    out.set(version, { version, name, sql, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  return [...out.values()].sort((a, b) => a.version.localeCompare(b.version));
}

export function planMigrations(files: MigrationFile[], applied: AppliedMigration[]): MigrationFile[] {
  const byVersion = new Map(files.map((f) => [f.version, f]));
  const done = new Set<string>();
  for (const a of applied) {
    const f = byVersion.get(a.version);
    if (!f) throw new Error(`migration ${a.version} is applied but has no file`);
    if (f.checksum !== a.checksum) throw new Error(`migration ${a.version} changed after being applied (checksum mismatch)`);
    done.add(a.version);
  }
  return files.filter((f) => !done.has(f.version));
}

export async function applyMigrations(client: pg.ClientBase, files: MigrationFile[]): Promise<string[]> {
  await client.query("create schema if not exists ops");
  await client.query(
    `create table if not exists ops.schema_migrations (
       version text primary key,
       name text not null,
       checksum text not null,
       applied_at timestamptz not null default now()
     )`,
  );
  await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
  try {
    // Re-read applied rows under the lock so planning sees other runners' work.
    const { rows } = await client.query<AppliedMigration>("select version, checksum from ops.schema_migrations");
    const pending = planMigrations(files, rows);
    const applied: string[] = [];
    for (const f of pending) {
      await client.query("BEGIN");
      try {
        await client.query(f.sql);
        await client.query("insert into ops.schema_migrations (version, name, checksum) values ($1, $2, $3)", [f.version, f.name, f.checksum]);
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw new Error(`migration ${f.version} failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      applied.push(f.version);
    }
    return applied;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => undefined);
  }
}
