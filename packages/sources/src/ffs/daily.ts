/**
 * Turns FFS records into one row per day (IST date), and reads/writes that table as CSV.
 */
import type { DailyRow } from "@koyna/hydrology";
import type { FfsRecord } from "./client.js";

export type { DailyRow };


/** Which FFS code feeds each column, with the nominal reading time used to pick one value per day. */
export const COLUMN_SOURCES: { column: Exclude<keyof DailyRow, "date">; codes: string[]; nominal: string }[] = [
  { column: "levelM", codes: ["HHS"], nominal: "08:00" },
  { column: "storageMcm", codes: ["STR"], nominal: "08:00" },
  { column: "inflowCumecs", codes: ["FIN"], nominal: "08:00" },
  { column: "outflowCumecs", codes: ["FOL", "FOU"], nominal: "08:00" },
  { column: "rainMm", codes: ["MPS"], nominal: "08:30" },
];

/** Codes that feed the daily table. */
export const FFS_CODES = [...new Set(COLUMN_SOURCES.flatMap((s) => s.codes))];

/**
 * Sub-daily telemetry (2022-05 onwards, hourly at best, with gaps). Stored raw and kept out of the daily table:
 * HHT sits on its own datum, which has jumped between years, so it is not a reservoir level.
 */
export const FFS_TELEMETRY_CODES = ["HHT", "IPC", "MPM", "BAT"];

/** Everything the database ingest stores. */
export const FFS_INGEST_CODES = [...FFS_CODES, ...FFS_TELEMETRY_CODES];

const minutesOfDay = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function toDailyRows(records: FfsRecord[]): DailyRow[] {
  const byDate = new Map<string, DailyRow>();
  // best[date|column] = distance (min) from the nominal time of the value currently kept
  const best = new Map<string, number>();

  for (const src of COLUMN_SOURCES) {
    const target = minutesOfDay(src.nominal);
    for (const r of records) {
      const priority = src.codes.indexOf(r.code);
      if (priority < 0 || r.value === null) continue;
      const date = r.time.slice(0, 10);
      // codes earlier in the list win; within a code, the reading closest to the nominal time wins
      const score = priority * 10_000 + Math.abs(minutesOfDay(r.time.slice(11, 16)) - target);
      const key = `${date}|${src.column}`;
      if ((best.get(key) ?? Infinity) <= score) continue;
      best.set(key, score);
      let row = byDate.get(date);
      if (!row) {
        row = { date, levelM: null, storageMcm: null, inflowCumecs: null, outflowCumecs: null, rainMm: null };
        byDate.set(date, row);
      }
      row[src.column] = r.value;
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Merge newer rows over older ones (same date ⇒ newer non-null values win). */
export function mergeDaily(older: DailyRow[], newer: DailyRow[]): DailyRow[] {
  const map = new Map(older.map((r) => [r.date, { ...r }]));
  for (const n of newer) {
    const o = map.get(n.date);
    if (!o) { map.set(n.date, { ...n }); continue; }
    for (const k of Object.keys(n) as (keyof DailyRow)[]) {
      if (k !== "date" && n[k] !== null) (o[k] as number | null) = n[k];
    }
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const HEADER = "date,level_m,storage_mcm,inflow_cumecs,outflow_cumecs,rain_mm";

export function dailyToCsv(rows: DailyRow[]): string {
  const f = (v: number | null) => (v === null ? "" : String(v));
  return [HEADER, ...rows.map((r) =>
    [r.date, f(r.levelM), f(r.storageMcm), f(r.inflowCumecs), f(r.outflowCumecs), f(r.rainMm)].join(","))].join("\n") + "\n";
}

export function dailyFromCsv(text: string): DailyRow[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines[0] !== HEADER) throw new Error(`unexpected daily CSV header: ${lines[0]}`);
  const n = (s: string | undefined) => (s === undefined || s === "" ? null : Number(s));
  return lines.slice(1).map((l) => {
    const c = l.split(",");
    return { date: c[0]!, levelM: n(c[1]), storageMcm: n(c[2]), inflowCumecs: n(c[3]), outflowCumecs: n(c[4]), rainMm: n(c[5]) };
  });
}
