/**
 * Compare our water-balance inflow (level + outflow + EAC) with CWC's reported inflow (FIN).
 *
 *   npm run validate:backcalc
 *
 * Reads data/ffs/koyna_daily.csv (run ingest:ffs first) and writes data/ffs/backcalc_validation.csv.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { backCalculateInflow, buildReservoirCurves, compareSeries, EacCurve, qcDaily, type DailyRow } from "@koyna/hydrology";
import { dailyFromCsv } from "@koyna/sources";

const repoRoot = path.resolve(import.meta.dirname, "..");
const eacPath = process.env.EAC_CSV_PATH || path.join(repoRoot, "data/reference/koyna_eac.csv");
const curvePath = path.join(repoRoot, "data/reference/koyna_reservoir_curve.csv");

const rawRows = dailyFromCsv(readFileSync(path.join(repoRoot, "data/ffs/koyna_daily.csv"), "utf8"));
const curves = buildReservoirCurves(
  EacCurve.fromCsv(readFileSync(eacPath, "utf8"), "Koyna EAC"),
  EacCurve.fromCsv(readFileSync(curvePath, "utf8"), "Koyna reservoir curve (mass-consistent)"),
);
const { rows, issues } = qcDaily(rawRows, curves.consistent);
const tally: Record<string, number> = {};
for (const i of issues) tally[i.reason] = (tally[i.reason] ?? 0) + 1;
console.log("QC removed:", JSON.stringify(tally));
for (const i of issues.filter((x) => x.removed && x.reason !== "inflow_zero_not_computed")) console.log(`  removed ${i.date} ${i.field}=${i.value} (${i.reason})`);
const beyond = issues.filter((x) => x.reason === "level_beyond_eac").map((x) => x.value);
if (beyond.length) console.log(`  ${beyond.length} real levels beyond the EAC table (${Math.min(...beyond)} … ${Math.max(...beyond)} m) — no inflow computed for those days`);
console.log();
const f1 = (x: number) => x.toFixed(1);

// ── 1. Coverage ─────────────────────────────────────────────────────────────
console.log("Coverage (days with a value)\nyear  level  inflow outflow rain  storage");
const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))];
for (const y of years) {
  const ys = rows.filter((r) => r.date.startsWith(y));
  const c = (k: keyof DailyRow) => String(ys.filter((r) => r[k] !== null).length).padStart(6);
  console.log(`${y} ${c("levelM")} ${c("inflowCumecs")} ${c("outflowCumecs")} ${c("rainMm")} ${c("storageMcm")}`);
}

// ── 2. Storage: CWC STR vs our official EAC ────────────────────────────────
const strPairs = rows.filter((r) => r.storageMcm !== null && r.levelM !== null && curves.official.inRange(r.levelM));
if (strPairs.length) {
  const d = strPairs.map((r) => r.storageMcm! - curves.official.capacityAt(r.levelM!));
  console.log(`\nStorage check, ${strPairs.length} days: CWC STR − our EAC = ` +
    `mean ${f1(d.reduce((a, b) => a + b, 0) / d.length)} MCM, range ${f1(Math.min(...d))} … ${f1(Math.max(...d))} MCM`);
}

const below = rows.filter((r) => r.storageMcm !== null && r.levelM !== null && r.levelM < curves.official.minElevation);
if (below.length) console.log(`CWC storage below our table: ${below.map((r) => `${r.levelM} m→${r.storageMcm}`).slice(0, 6).join(", ")} … (${below.length} days) — CWC has a longer curve`);

// ── 3. Back-calculated inflow ──────────────────────────────────────────────
const obs = rows.filter((r) => r.levelM !== null && r.outflowCumecs !== null).map((r) => ({
  time: `${r.date}T08:00:00+05:30`, levelM: r.levelM!, outflowCumecs: r.outflowCumecs!,
}));
const ours = new Map(backCalculateInflow(obs, curves)
  .filter((r) => r.inflowCumecs !== null && !r.flags.includes("time_gap"))
  .map((r) => [r.time.slice(0, 10), r]));
const fin = new Map(rows.filter((r) => r.inflowCumecs !== null).map((r) => [r.date, r.inflowCumecs!]));
console.log(`\nBack-calculated days: ${ours.size}; days with CWC inflow: ${fin.size}`);

const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
};
const monsoon = (date: string) => { const m = Number(date.slice(5, 7)); return m >= 6 && m <= 10; };

console.log("\nTiming check — which day's FIN matches our inflow best (monsoon days):");
for (const lag of [-1, 0, 1]) {
  const pairs = [...ours].filter(([d]) => monsoon(d) && fin.has(shift(d, lag)))
    .map(([d, r]) => ({ sim: r.inflowCumecs!, obs: fin.get(shift(d, lag))! }));
  const m = compareSeries(pairs);
  console.log(`  FIN(day ${lag >= 0 ? "+" : ""}${lag}): n=${m.n} r=${m.r.toFixed(3)} NSE=${m.nse.toFixed(3)}`);
}

const report = (label: string, pred: (d: string) => boolean) => {
  const pairs = [...ours].filter(([d]) => pred(d) && fin.has(d)).map(([d, r]) => ({ sim: r.inflowCumecs!, obs: fin.get(d)! }));
  const m = compareSeries(pairs);
  console.log(`${label.padEnd(16)} n=${String(m.n).padStart(4)}  NSE=${m.nse.toFixed(3)}  KGE=${m.kge.toFixed(3)}  r=${m.r.toFixed(3)}  ` +
    `bias=${f1(m.bias)} m³/s  volume ratio=${m.volumeRatio.toFixed(3)}  RMSE=${f1(m.rmse)}`);
};
console.log("\nOurs vs CWC FIN (same day):");
report("all days", () => true);
report("monsoon Jun–Oct", monsoon);
report("non-monsoon", (d) => !monsoon(d));
for (const y of years) report(`  monsoon ${y}`, (d) => d.startsWith(y) && monsoon(d));

// Daily level readings carry timing noise (alternating ±ΔS on consecutive days); a 3-day mean shows the skill without it.
const mean3 = (get: (d: string) => number | undefined, d: string) => {
  const v = [-1, 0, 1].map((k) => get(shift(d, k)));
  return v.every((x) => x !== undefined) ? (v as number[]).reduce((a, b) => a + b, 0) / 3 : undefined;
};
const p3 = [...ours.keys()].filter(monsoon).map((d) => ({
  sim: mean3((x) => ours.get(x)?.inflowCumecs ?? undefined, d), obs: mean3((x) => fin.get(x), d),
})).filter((p): p is { sim: number; obs: number } => p.sim !== undefined && p.obs !== undefined);
const m3 = compareSeries(p3);
console.log(`\n3-day mean, monsoon: n=${m3.n} NSE=${m3.nse.toFixed(3)} KGE=${m3.kge.toFixed(3)} r=${m3.r.toFixed(3)} volume ratio=${m3.volumeRatio.toFixed(3)}`);

// Dry season: CWC gives no inflow, so the level fall not explained by FOL is an unrecorded withdrawal
// (most likely the western powerhouse draw) plus evaporation.
console.log("\nDry-season unexplained draw (−our inflow), median by month:");
for (const m of ["11", "12", "01", "02", "03", "04", "05"]) {
  const v = [...ours].filter(([d]) => d.slice(5, 7) === m).map(([, r]) => -r.inflowCumecs!).sort((a, b) => a - b);
  if (v.length) console.log(`  ${m}: ${f1(v[v.length >> 1]!)} m³/s (n=${v.length})`);
}

// ── 4. Detail file ─────────────────────────────────────────────────────────
const lines = ["date,level_m,outflow_cumecs,storage_term_cumecs,ours_inflow_cumecs,cwc_inflow_cumecs,diff_cumecs,flags"];
for (const [d, r] of ours) {
  const c = fin.get(d);
  lines.push([d, r.levelM, r.outflowCumecs, r.storageTermCumecs!.toFixed(2), r.inflowCumecs!.toFixed(2),
    c ?? "", c === undefined ? "" : (r.inflowCumecs! - c).toFixed(2), r.flags.join("|")].join(","));
}
const out = path.join(repoRoot, "data/ffs/backcalc_validation.csv");
writeFileSync(out, lines.join("\n") + "\n");
console.log(`\nwrote ${path.relative(repoRoot, out)}`);
