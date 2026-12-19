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
import { ingestFfs, recomputeInflow, safeErrorTag } from "@koyna/ingest";
import { FFS_INGEST_CODES } from "@koyna/sources";
import { USAGE, decideRecompute, parseArgs } from "./backfill-lib.js";

const repoRoot = path.resolve(import.meta.dirname, "..");
const IST_MS = 5.5 * 3600_000;

const parsed = parseArgs(process.argv.slice(2), FFS_INGEST_CODES);
if (!parsed.ok) {
  console.error(`${parsed.error}
${USAGE}`);
  process.exit(2);
}
const { force, noRecompute, codes } = parsed.args;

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
    // Error detail stays in ops.ingest_run.error; the console gets counts only.
    console.log(`${code}: ${r.status} fetched ${c.fetched} inserted ${c.inserted} unchanged ${c.unchanged} skipped ${c.skipped}${r.errors.length ? ` (${r.errors.length} error(s); see ops.ingest_run)` : ""}`);
    if (r.status !== "ok") failed = true;
  }
  // Always recompute over every stored measured day, so a recompute that failed on an earlier run is repaired.
  const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
  let minDay: string | null = null;
  if (!noRecompute) {
    const m = await client.query<{ d: string | null }>("select min(day)::text as d from api.reservoir_daily");
    minDay = m.rows[0]?.d ?? null;
  }
  const decision = decideRecompute({ noRecompute, minDay, today });
  if (decision.action === "skip") {
    console.log(decision.reason);
  } else {
    try {
      const n = await recomputeInflow(client, decision.from, decision.to, curves);
      console.log(`derived inflow recomputed ${decision.from}..${decision.to}: ${n} days`);
    } catch (e) {
      console.error("inflow recompute failed:", safeErrorTag(e));
      failed = true;
    }
  }
} catch (e) {
  console.error("backfill failed:", safeErrorTag(e));
  failed = true;
} finally {
  await client.end().catch(() => undefined);
}
process.exit(failed ? 1 : 0);
