/**
 * Local, resumable backfill of CWC FFS history into Postgres (obs.reading), then derived inflow.
 *
 *   npm run backfill:ffs                       # all codes, skipping codes whose last backfill run was ok
 *   npm run backfill:ffs -- --force            # redo every code
 *   npm run backfill:ffs -- --codes HHS,STR    # only these codes
 *
 * Reads INGEST_DATABASE_URL from the environment (never printed). Run by hand; never from CI or the Worker.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { buildReservoirCurves, EacCurve } from "@koyna/hydrology";
import { ingestFfs, recomputeInflow } from "@koyna/ingest";
import { FFS_CODES } from "@koyna/sources";

const repoRoot = path.resolve(import.meta.dirname, "..");
const IST_MS = 5.5 * 3600_000;

const args = process.argv.slice(2);
const force = args.includes("--force");
const ci = args.indexOf("--codes");
const codes = ci >= 0 ? (args[ci + 1] ?? "").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean) : [...FFS_CODES];
const unknown = codes.filter((c) => !(FFS_CODES as readonly string[]).includes(c));
if (codes.length === 0 || unknown.length > 0) {
  console.error(`Unknown or empty --codes (${unknown.join(",") || "none"}); valid: ${FFS_CODES.join(",")}`);
  process.exit(2);
}

const url = process.env.INGEST_DATABASE_URL;
if (!url) {
  console.error("INGEST_DATABASE_URL is not set. Export it in your shell before running the backfill.");
  process.exit(2);
}

const curves = buildReservoirCurves(
  EacCurve.fromCsv(readFileSync(path.join(repoRoot, "data/reference/koyna_eac.csv"), "utf8"), "Koyna EAC"),
  EacCurve.fromCsv(readFileSync(path.join(repoRoot, "data/reference/koyna_reservoir_curve.csv"), "utf8"), "Koyna reservoir curve (mass-consistent)"),
);

const client = new pg.Client({ connectionString: url });
let failed = false;
try {
  await client.connect();
  let minDay: string | undefined;
  for (const code of codes) {
    const source = `cwc-ffs:backfill:${code}`;
    if (!force) {
      const last = await client.query<{ status: string }>(
        "select status from ops.ingest_run where source = $1 order by started_at desc, id desc limit 1",
        [source],
      );
      if (last.rows[0]?.status === "ok") {
        console.log(`${code}: skipped (last backfill ok; use --force to redo)`);
        continue;
      }
    }
    const r = await ingestFfs(client, { codes: [code], source, timeoutMs: 300_000 });
    const c = r.counts;
    console.log(`${code}: ${r.status} fetched ${c.fetched} inserted ${c.inserted} unchanged ${c.unchanged} skipped ${c.skipped}${r.errors.length ? ` errors: ${r.errors.join("; ")}` : ""}`);
    if (r.status !== "ok") failed = true;
    if (c.days[0] && (!minDay || c.days[0] < minDay)) minDay = c.days[0];
  }
  if (minDay) {
    const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
    const n = await recomputeInflow(client, minDay, today, curves);
    console.log(`derived inflow recomputed ${minDay}..${today}: ${n} days`);
  } else {
    console.log("nothing new stored; inflow recompute not needed");
  }
} catch (e) {
  console.error("backfill failed:", e instanceof Error ? e.message.slice(0, 300) : "unknown");
  failed = true;
} finally {
  await client.end().catch(() => undefined);
}
process.exit(failed ? 1 : 0);
