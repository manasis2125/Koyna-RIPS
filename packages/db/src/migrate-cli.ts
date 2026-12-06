/**
 * Apply pending SQL migrations. Usage: `npm run db:migrate [-- --test | --dry-run]`.
 * Uses the direct (unpooled) URL, or TEST_DATABASE_URL with --test. Prints versions and names only.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { connectionString } from "./index.js";
import { applyMigrations, planMigrations, readMigrations } from "./migrate.js";

const envFile = fileURLToPath(new URL("../../../.env.local", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

class ConnectError extends Error {}

try {
  const dir = fileURLToPath(new URL("../migrations", import.meta.url));
  const args = new Set(process.argv.slice(2));
  const files = readMigrations(dir);

  if (args.has("--dry-run")) {
    const pending = planMigrations(files, []);
    if (pending.length === 0) console.log("no migrations");
    for (const f of pending) console.log(`pending ${f.version} ${f.name}`);
  } else {
    let url: string;
    if (args.has("--test")) {
      const v = process.env.TEST_DATABASE_URL;
      if (!v) throw new Error("TEST_DATABASE_URL is not set");
      url = v;
    } else {
      url = connectionString("direct");
    }
    const client = new pg.Client({ connectionString: url });
    try {
      await client.connect();
    } catch {
      throw new ConnectError();
    }
    try {
      const applied = await applyMigrations(client, files);
      if (applied.length === 0) console.log("up to date");
      for (const v of applied) console.log(`applied ${v} ${files.find((f) => f.version === v)!.name}`);
    } finally {
      await client.end();
    }
  }
} catch (e) {
  console.error(e instanceof ConnectError
    ? "migrate failed: could not connect (check DATABASE_URL_UNPOOLED / TEST_DATABASE_URL)"
    : `migrate failed: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exitCode = 1;
}
