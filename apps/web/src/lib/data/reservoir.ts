/**
 * Dashboard data adapter.
 *
 * Today it reads the local CWC FFS daily table (`data/ffs/koyna_daily.csv`), which is git-ignored and
 * therefore only present in a development checkout. In production this module is replaced by a query
 * against `api.reservoir_daily`; the shape below is the contract the UI is written against, so the swap
 * does not touch a single component.
 *
 * Rules enforced here, not in the components:
 *  - `FIN = 0` means "not computed" in CWC data → null, never a measured zero.
 *  - reported storage is used when present; otherwise storage is derived from the curve and labelled.
 *  - every KPI carries its own provenance and the date it refers to.
 */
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
  /** File modification time, used as the "retrieved at" provenance stamp. */
  modifiedAt: string;
}

export type RangeKey = "7d" | "30d" | "season" | "all";

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "7 d" },
  { key: "30d", label: "30 d" },
  { key: "season", label: "Season" },
  { key: "all", label: "All" },
];

export interface Kpi {
  value: number | null;
  provenance: Provenance;
  asOf: string | null;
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
    outflow: Kpi;
    rain: Kpi;
    seasonRetainedMcm: number | null;
    seasonCoverage: number;
    freeboardFrlM: number | null;
  };
  zeroInflowDays: number;
}

const HEADER = "date,level_m,storage_mcm,inflow_cumecs,outflow_cumecs,rain_mm";
const CANDIDATES = [
  path.resolve(process.cwd(), "../../data/ffs/koyna_daily.csv"),
  path.resolve(process.cwd(), "data/ffs/koyna_daily.csv"),
];

const numOrNull = (s: string | undefined): number | null => {
  if (s === undefined || s === "") return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

let cache: { key: string; table: DailyTable } | null = null;

export function loadDaily(): DailyTable | null {
  const file = CANDIDATES.find((p) => existsSync(p));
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
  const table: DailyTable = { rows, file, zeroInflowDays, modifiedAt: mtime.toISOString() };
  cache = { key, table };
  return table;
}

/** Indian water year: 1 June – 31 May. */
export function seasonStart(asOf: string): string {
  const [year, month] = asOf.split("-").map(Number);
  return month! >= 6 ? `${year}-06-01` : `${year! - 1}-06-01`;
}

function cutoff(range: RangeKey, asOf: string): string {
  switch (range) {
    case "7d":
      return addDays(asOf, -6);
    case "30d":
      return addDays(asOf, -29);
    case "season":
      return seasonStart(asOf);
    case "all":
      return "0000-01-01";
  }
}

const MCM_PER_CUMEC_DAY = 86_400 / 1_000_000;

export function buildDashboard(range: RangeKey, table: DailyTable, deadMcm: number, liveMcm: number, frl: number): Dashboard {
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
        outflow: { value: null, provenance: "missing", asOf: null },
        rain: { value: null, provenance: "missing", asOf: null },
        seasonRetainedMcm: null,
        seasonCoverage: 0,
        freeboardFrlM: null,
      },
      zeroInflowDays: table.zeroInflowDays,
    };
  }

  const from = cutoff(range, asOf);
  const rows = table.rows.filter((r) => r.date >= from && r.date <= asOf);

  const prev = table.rows.find((r) => r.date === addDays(latest.date, -1));
  const levelChange24h = prev?.levelM !== null && prev?.levelM !== undefined && latest.levelM !== null
    ? latest.levelM - prev.levelM
    : null;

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
    if (r.inflowCumecs === null || r.outflowCumecs === null) continue;
    retained += (r.inflowCumecs - r.outflowCumecs) * MCM_PER_CUMEC_DAY;
    usableDays++;
  }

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
      outflow: { value: latest.outflowCumecs, provenance: latest.outflowCumecs === null ? "missing" : "measured", asOf: latest.date },
      rain: { value: latest.rainMm, provenance: latest.rainMm === null ? "missing" : "measured", asOf: latest.date },
      seasonRetainedMcm: usableDays === 0 ? null : retained,
      seasonCoverage: seasonDays === 0 ? 0 : usableDays / seasonDays,
      freeboardFrlM: latest.levelM === null ? null : frl - latest.levelM,
    },
    zeroInflowDays: table.zeroInflowDays,
  };
}
