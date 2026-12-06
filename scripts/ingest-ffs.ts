/**
 * Pull Koyna daily data from CWC FFS into data/ffs/koyna_daily.csv.
 *
 *   npm run ingest:ffs            # incremental: re-fetch the last 10 days and merge (full pull if no file yet)
 *   npm run ingest:ffs -- --full  # re-download the whole history (~once; heavy for their server)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dailyFromCsv, dailyToCsv, FFS_CODES, fetchSeries, KOYNA_STATION, mergeDaily, toDailyRows, type FfsRecord } from "@koyna/sources";

const repoRoot = path.resolve(import.meta.dirname, "..");

const outFile = path.join(repoRoot, "data/ffs/koyna_daily.csv");
const full = process.argv.includes("--full") || !existsSync(outFile);
const existing = full ? [] : dailyFromCsv(readFileSync(outFile, "utf8"));

let since: string | undefined;
if (!full && existing.length) {
  const last = new Date(`${existing.at(-1)!.date}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - 10); // re-fetch a margin: CWC sometimes corrects recent values
  since = `${last.toISOString().slice(0, 10)}T00:00:00`;
}

console.log(`FFS ${KOYNA_STATION}: ${full ? "full history" : `since ${since}`}`);
const records: FfsRecord[] = [];
for (const code of FFS_CODES) {
  const { records: r, skipped } = await fetchSeries(code, { since });
  console.log(`  ${code}: ${r.length} records, ${skipped} skipped${r.length ? ` (${r[0]!.time} … ${r.at(-1)!.time})` : ""}`);
  records.push(...r);
}

const merged = mergeDaily(existing, toDailyRows(records));
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, dailyToCsv(merged));
console.log(`wrote ${merged.length} days → ${path.relative(repoRoot, outFile)} (${merged[0]?.date} … ${merged.at(-1)?.date})`);
