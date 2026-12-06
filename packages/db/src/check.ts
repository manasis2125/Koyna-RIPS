/** Connectivity check: server version, database, and PostGIS availability. Prints no connection details. */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPool } from "./index.js";

const envFile = fileURLToPath(new URL("../../../.env.local", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const pool = createPool("pooled", 1);
try {
  const { rows: [info] } = await pool.query<{ version: string; db: string }>(
    "select current_setting('server_version') as version, current_database() as db",
  );
  const { rows: ext } = await pool.query<{ name: string; default_version: string; installed_version: string | null }>(
    "select name, default_version, installed_version from pg_available_extensions where name in ('postgis', 'postgis_raster', 'pg_stat_statements') order by name",
  );
  console.log(`connected: Postgres ${info.version}, database "${info.db}"`);
  for (const e of ext) console.log(`  ${e.name}: available ${e.default_version}, installed ${e.installed_version ?? "no"}`);
  if (!ext.some((e) => e.name === "postgis")) console.log("  WARNING: PostGIS not available on this compute");
} finally {
  await pool.end();
}
