import "server-only";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { storageAtLevel } from "@/lib/koyna";
import type { Provenance } from "@/lib/provenance";
import { addDays } from "@/lib/format";

export interface DailyRow {
  date: string;
  levelM: number | null;
  storageMcm: number | null;
  inflowCumecs: number | null;
  outflowCumecs: number | null;
  rainMm: number | null;
  /** True when CWC reported FIN = 0, which means "not computed" rather than a real zero. */
  inflowReportedZero: boolean;
}

export interface DailyTable {
  rows: DailyRow[];
  file: string;
  zeroInflowDays: number;
  modifiedAt: string;
}

export interface BackcalcRow {
  date: string;
  levelM: number | null;
  outflowCumecs: number | null;
  storageTermCumecs: number | null;
  oursInflowCumecs: number | null;
  cwcInflowCumecs: number | null;
  diffCumecs: number | null;
  flags: string;
}

export interface Gr4jParams {
  product: string;
  x1: number;
  x2: number;
  x3: number;
  x4: number;
  rainMultiplier: number;
  objective: string;
  calibration: [number, number];
  validation: [number, number];
  oneMinusKge: number;
}

export interface Gr4jSimRow {
  date: string;
  precipMm: number | null;
  petMm: number | null;
  lakeAreaKm2: number | null;
  simInflowCumecs: number | null;
}

export type RangeKey = "7d" | "30d" | "season" | "2019-flood" | "2021-flood" | "all";

export const RANGES: { key: RangeKey; label: string; note?: string }[] = [
  { key: "7d", label: "7 d" },
  { key: "30d", label: "30 d" },
  { key: "season", label: "Season" },
  { key: "2019-flood", label: "2019 Flood", note: "15 Jul – 15 Sep 2019" },
  { key: "2021-flood", label: "2021 Flood", note: "01 Jul – 31 Aug 2021" },
  { key: "all", label: "All" },
];

export interface Kpi {
  value: number | null;
  provenance: Provenance;
  asOf: string | null;
}

export interface WindowSummary {
  from: string;
  to: string;
  peakLevelM: number | null;
  peakLevelDate: string | null;
  peakInflowCumecs: number | null;
  peakInflowSource: Provenance;
  peakOutflowCumecs: number | null;
  totalRainMm: number | null;
  netRetainedMcm: number | null;
  netRetainedCoverage: number;
  flowSourceNote: string;
}

export interface Dashboard {
  range: RangeKey;
  asOf: string | null;
  rows: DailyRow[];
  kpis: {
    level: Kpi;
    levelChange24h: number | null;
    storage: Kpi;
    pctLive: number | null;
    inflow: Kpi;
    backcalcLatest: Kpi;
    outflow: Kpi;
    rain: Kpi;
    seasonRetainedMcm: number | null;
    seasonCoverage: number;
    freeboardFrlM: number | null;
  };
  windowSummary: WindowSummary | null;
  zeroInflowDays: number;
}

const HEADER = "date,level_m,storage_mcm,inflow_cumecs,outflow_cumecs,rain_mm";
const resolveData = (rel: string) =>
  [path.resolve(process.cwd(), "../../data", rel), path.resolve(process.cwd(), "data", rel)].find((p) => existsSync(p));

const numOrNull = (s: string | undefined): number | null => {
  if (s === undefined || s === "") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

let cache: { key: string; table: DailyTable } | null = null;

export function loadDaily(): DailyTable | null {
  const file = resolveData("ffs/koyna_daily.csv");
  if (!file) return null;
  const mtime = statSync(file).mtime;
  const key = `${file}:${mtime.getTime()}`;
  if (cache?.key === key) return cache.table;

  const text = readFileSync(file, "utf8").trim();
  const lines = text.split(/\r?\n/);
  if (lines[0] !== HEADER) throw new Error(`unexpected daily CSV header: ${lines[0]}`);
  let zeroInflowDays = 0;
  const rows: DailyRow[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const inflow = numOrNull(c[3]);
    const zero = inflow === 0;
    if (zero) zeroInflowDays++;
    rows.push({
      date: c[0]!,
      levelM: numOrNull(c[1]),
      storageMcm: numOrNull(c[2]),
      inflowCumecs: zero ? null : inflow,
      outflowCumecs: numOrNull(c[4]),
      rainMm: numOrNull(c[5]),
      inflowReportedZero: zero,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));

  // Apply QC rules matching packages/hydrology/src/qc.ts (remove implausible typos & isolated spikes)
  const dayDiff = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
  for (const r of rows) {
    if (r.levelM !== null && (r.levelM < 600 || r.levelM > 662)) {
      r.levelM = null;
    }
  }
  const withLevel = rows.filter((r) => r.levelM !== null);
  const spikeDates = new Set<string>();
  for (let i = 1; i < withLevel.length - 1; i++) {
    const a = withLevel[i - 1]!, b = withLevel[i]!, c = withLevel[i + 1]!;
    if (dayDiff(a.date, b.date) !== 1 || dayDiff(b.date, c.date) !== 1) continue;
    const mid = (a.levelM! + c.levelM!) / 2;
    if (Math.abs(b.levelM! - mid) > 1.0 && Math.abs(c.levelM! - a.levelM!) < 1.0) {
      spikeDates.add(b.date);
    }
  }
  for (const r of rows) {
    if (spikeDates.has(r.date)) r.levelM = null;
    if (r.storageMcm !== null && r.levelM !== null) {
      const est = storageAtLevel(r.levelM);
      if (est !== null && Math.abs(r.storageMcm - est) > 50) r.storageMcm = null;
    }
  }

  const table: DailyTable = { rows, file, zeroInflowDays, modifiedAt: mtime.toISOString() };
  cache = { key, table };
  return table;
}

let backcalcCache: { key: string; map: Map<string, BackcalcRow> } | null = null;

export function loadBackcalc(): Map<string, BackcalcRow> | null {
  const file = resolveData("ffs/backcalc_validation.csv");
  if (!file) return null;
  const key = `${file}:${statSync(file).mtimeMs}`;
  if (backcalcCache?.key === key) return backcalcCache.map;

  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const map = new Map<string, BackcalcRow>();
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    if (!c[0]) continue;
    map.set(c[0], {
      date: c[0],
      levelM: numOrNull(c[1]),
      outflowCumecs: numOrNull(c[2]),
      storageTermCumecs: numOrNull(c[3]),
      oursInflowCumecs: numOrNull(c[4]),
      cwcInflowCumecs: numOrNull(c[5]),
      diffCumecs: numOrNull(c[6]),
      flags: c[7] ?? "",
    });
  }
  backcalcCache = { key, map };
  return map;
}

let gr4jCache: { key: string; data: { params: Gr4jParams | null; byDate: Map<string, Gr4jSimRow> } } | null = null;

export function loadGr4jSim(): { params: Gr4jParams | null; byDate: Map<string, Gr4jSimRow> } | null {
  const simFile = resolveData("model/gr4j_lumped_ecmwf_sim.csv");
  if (!simFile) return null;
  const paramFile = resolveData("model/gr4j_lumped_ecmwf.json");
  const key = `${simFile}:${statSync(simFile).mtimeMs}`;
  if (gr4jCache?.key === key) return gr4jCache.data;

  let params: Gr4jParams | null = null;
  if (paramFile) {
    const raw = JSON.parse(readFileSync(paramFile, "utf8")) as {
      product: string;
      x1: number;
      x2: number;
      x3: number;
      x4: number;
      rain_multiplier: number;
      objective: string;
      calibration: [number, number];
      validation: [number, number];
      one_minus_kge: number;
    };
    params = {
      product: raw.product,
      x1: raw.x1,
      x2: raw.x2,
      x3: raw.x3,
      x4: raw.x4,
      rainMultiplier: raw.rain_multiplier,
      objective: raw.objective,
      calibration: raw.calibration,
      validation: raw.validation,
      oneMinusKge: raw.one_minus_kge,
    };
  }

  const lines = readFileSync(simFile, "utf8").trim().split(/\r?\n/);
  const byDate = new Map<string, Gr4jSimRow>();
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    if (!c[0]) continue;
    byDate.set(c[0], {
      date: c[0],
      precipMm: numOrNull(c[1]),
      petMm: numOrNull(c[2]),
      lakeAreaKm2: numOrNull(c[3]),
      simInflowCumecs: numOrNull(c[6]),
    });
  }
  const data = { params, byDate };
  gr4jCache = { key, data };
  return data;
}

/** Indian water year: 1 June – 31 May. */
export function seasonStart(asOf: string): string {
  const [year, month] = asOf.split("-").map(Number);
  return month! >= 6 ? `${year}-06-01` : `${year! - 1}-06-01`;
}

function windowBounds(range: RangeKey, asOf: string): { from: string; to: string } {
  switch (range) {
    case "7d":
      return { from: addDays(asOf, -6), to: asOf };
    case "30d":
      return { from: addDays(asOf, -29), to: asOf };
    case "season":
      return { from: seasonStart(asOf), to: asOf };
    case "2019-flood":
      return { from: "2019-07-15", to: "2019-09-15" };
    case "2021-flood":
      return { from: "2021-07-01", to: "2021-08-31" };
    case "all":
      return { from: "0000-01-01", to: asOf };
  }
}

const MCM_PER_CUMEC_DAY = 86_400 / 1_000_000;

export function buildDashboard(
  range: RangeKey,
  table: DailyTable,
  deadMcm: number,
  liveMcm: number,
  frl: number,
  backcalc?: Map<string, BackcalcRow> | null,
): Dashboard {
  const latest = [...table.rows].reverse().find((r) => r.levelM !== null) ?? null;
  const asOf = latest?.date ?? table.rows.at(-1)?.date ?? null;
  if (!latest || !asOf) {
    return {
      range,
      asOf: null,
      rows: [],
      kpis: {
        level: { value: null, provenance: "missing", asOf: null },
        levelChange24h: null,
        storage: { value: null, provenance: "missing", asOf: null },
        pctLive: null,
        inflow: { value: null, provenance: "missing", asOf: null },
        backcalcLatest: { value: null, provenance: "missing", asOf: null },
        outflow: { value: null, provenance: "missing", asOf: null },
        rain: { value: null, provenance: "missing", asOf: null },
        seasonRetainedMcm: null,
        seasonCoverage: 0,
        freeboardFrlM: null,
      },
      windowSummary: null,
      zeroInflowDays: table.zeroInflowDays,
    };
  }

  const { from, to } = windowBounds(range, asOf);
  const rows = table.rows.filter((r) => r.date >= from && r.date <= to);

  const prev = table.rows.find((r) => r.date === addDays(latest.date, -1));
  const levelChange24h =
    prev?.levelM !== null && prev?.levelM !== undefined && latest.levelM !== null ? latest.levelM - prev.levelM : null;

  const derivedStorage = latest.storageMcm === null && latest.levelM !== null ? storageAtLevel(latest.levelM) : null;
  const storage = latest.storageMcm ?? derivedStorage;
  const storageProvenance: Provenance = latest.storageMcm !== null ? "measured" : storage === null ? "missing" : "derived";

  const seasonFrom = seasonStart(asOf);
  let retained = 0;
  let usableDays = 0;
  let seasonDays = 0;
  for (const r of table.rows) {
    if (r.date < seasonFrom || r.date > asOf) continue;
    seasonDays++;
    const inflow = r.inflowCumecs ?? backcalc?.get(r.date)?.oursInflowCumecs ?? null;
    if (inflow === null || r.outflowCumecs === null) continue;
    retained += (inflow - r.outflowCumecs) * MCM_PER_CUMEC_DAY;
    usableDays++;
  }

  // Compute summary over the active plotted window (important for 2019/2021 flood views).
  let peakLevelM: number | null = null;
  let peakLevelDate: string | null = null;
  let peakInflowMeasured: number | null = null;
  let peakInflowBackcalc: number | null = null;
  let peakOutflowCumecs: number | null = null;
  let rainSum = 0;
  let rainDays = 0;
  let winRetained = 0;
  let winFlowDays = 0;
  let usedDerivedForRetention = false;

  for (const r of rows) {
    if (r.levelM !== null && (peakLevelM === null || r.levelM > peakLevelM)) {
      peakLevelM = r.levelM;
      peakLevelDate = r.date;
    }
    if (r.inflowCumecs !== null && (peakInflowMeasured === null || r.inflowCumecs > peakInflowMeasured)) {
      peakInflowMeasured = r.inflowCumecs;
    }
    const bc = backcalc?.get(r.date)?.oursInflowCumecs ?? null;
    if (bc !== null && (peakInflowBackcalc === null || bc > peakInflowBackcalc)) {
      peakInflowBackcalc = bc;
    }
    if (r.outflowCumecs !== null && (peakOutflowCumecs === null || r.outflowCumecs > peakOutflowCumecs)) {
      peakOutflowCumecs = r.outflowCumecs;
    }
    if (r.rainMm !== null) {
      rainSum += r.rainMm;
      rainDays++;
    }
    const inflowForBalance = r.inflowCumecs ?? bc;
    if (inflowForBalance !== null && r.outflowCumecs !== null) {
      if (r.inflowCumecs === null && bc !== null) usedDerivedForRetention = true;
      winRetained += (inflowForBalance - r.outflowCumecs) * MCM_PER_CUMEC_DAY;
      winFlowDays++;
    }
  }

  const latestBackcalc = backcalc?.get(latest.date)?.oursInflowCumecs ?? null;

  return {
    range,
    asOf,
    rows,
    kpis: {
      level: { value: latest.levelM, provenance: "measured", asOf: latest.date },
      levelChange24h,
      storage: { value: storage, provenance: storageProvenance, asOf: latest.date },
      pctLive: storage === null ? null : ((storage - deadMcm) / liveMcm) * 100,
      inflow: { value: latest.inflowCumecs, provenance: latest.inflowCumecs === null ? "missing" : "measured", asOf: latest.date },
      backcalcLatest: {
        value: latestBackcalc,
        provenance: latestBackcalc === null ? "missing" : "derived",
        asOf: latest.date,
      },
      outflow: { value: latest.outflowCumecs, provenance: latest.outflowCumecs === null ? "missing" : "measured", asOf: latest.date },
      rain: { value: latest.rainMm, provenance: latest.rainMm === null ? "missing" : "measured", asOf: latest.date },
      seasonRetainedMcm: usableDays === 0 ? null : retained,
      seasonCoverage: seasonDays === 0 ? 0 : usableDays / seasonDays,
      freeboardFrlM: latest.levelM === null ? null : frl - latest.levelM,
    },
    windowSummary: rows.length
      ? {
          from: rows[0]!.date,
          to: rows.at(-1)!.date,
          peakLevelM,
          peakLevelDate,
          peakInflowCumecs: peakInflowMeasured ?? peakInflowBackcalc,
          peakInflowSource: peakInflowMeasured !== null ? "measured" : peakInflowBackcalc !== null ? "derived" : "missing",
          peakOutflowCumecs,
          totalRainMm: rainDays > 0 ? rainSum : null,
          netRetainedMcm: winFlowDays > 0 ? winRetained : null,
          netRetainedCoverage: rows.length > 0 ? winFlowDays / rows.length : 0,
          flowSourceNote: usedDerivedForRetention ? "FIN supplemented by wb-1.2 where FIN = 0" : "CWC FIN − FOL",
        }
      : null,
    zeroInflowDays: table.zeroInflowDays,
  };
}
