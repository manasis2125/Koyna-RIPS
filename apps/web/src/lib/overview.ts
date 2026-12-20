import { EacCurve, qcDaily, type QcIssue } from "@koyna/hydrology";
import type { DailyRow } from "./api.js";
import { addDays, daysBetween } from "./format.js";
import type { CurvePoint, KoynaReference, OfficialEacPoint } from "./koyna.js";
import type { Provenance } from "./provenance.js";

/** One chart day. `level`/`inflow` are CWC values after our display QC; nothing is filled in. */
export interface OverviewPoint {
  date: string;
  level: number | null;
  inflow: number | null;
  /** Our water-balance inflow. */
  backcalc: number | null;
  outflow: number | null;
  /** Flags on `backcalc`. */
  flags: string[];
  /** Live storage (MCM) from the mass-consistent curve at the CWC level; null without a level. Derived. */
  storageMcm: number | null;
}

export interface Latest {
  day: string;
  levelM: number;
  levelChangeM: number | null;
  storageMcm: number | null;
  storageProvenance: Provenance;
  /** Share of the live storage at the operational FRL (not the lower 1960s design FRL). */
  pctLive: number | null;
  inflowMeasured: number | null;
  /** CWC sent FIN = 0, which it does when it has not computed an inflow. */
  inflowReportedZero: boolean;
  inflowDerived: number | null;
  flags: string[];
  outflow: number | null;
  belowFrlM: number;
}

export interface OverviewData {
  latest: Latest | null;
  points: OverviewPoint[];
  /** CWC levels left off the chart because our QC reads them as typos. Listed on the page, never silent. */
  removedLevels: { day: string; value: number }[];
}

/** Storage (MCM) at a level, linear between curve rows. Null outside the curve: never extrapolated. */
export function storageAt(curve: readonly CurvePoint[], levelM: number): number | null {
  const i = curve.findIndex((p) => p.levelM >= levelM);
  if (i < 0 || (i === 0 && curve[0]!.levelM !== levelM)) return null;
  const b = curve[i]!;
  if (b.levelM === levelM) return b.storageMcm;
  const a = curve[i - 1]!;
  return a.storageMcm + ((levelM - a.levelM) / (b.levelM - a.levelM)) * (b.storageMcm - a.storageMcm);
}

export function buildOverview(
  rows: readonly DailyRow[],
  reference: KoynaReference,
  curve: readonly CurvePoint[],
  eac: readonly OfficialEacPoint[],
): OverviewData {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  const eacCurve = new EacCurve(eac.map((r) => ({ elevation: r.levelM, capacity: r.capacityMcm, area: r.areaKm2 })), "official");
  const qc = qcDaily(
    sorted.map((r) => ({
      date: r.day, levelM: r.level_m, storageMcm: r.storage_mcm, inflowCumecs: r.inflow_measured_cumecs,
      outflowCumecs: r.outflow_cumecs, rainMm: null,
    })),
    eacCurve,
  );
  const byDay = new Map(sorted.map((r, i) => [r.day, { raw: r, clean: qc.rows[i]! }]));
  const removedLevels = qc.issues
    .filter((i: QcIssue) => i.removed && i.field === "levelM")
    .map((i: QcIssue) => ({ day: i.date, value: i.value }));

  // One point per calendar day, so a missing day is a visible gap instead of a squeezed axis.
  const points: OverviewPoint[] = [];
  if (sorted.length > 0) {
    const first = sorted[0]!.day;
    const n = daysBetween(first, sorted.at(-1)!.day);
    for (let i = 0; i <= n; i++) {
      const date = addDays(first, i);
      const d = byDay.get(date);
      const level = d?.clean.levelM ?? null;
      points.push({
        date,
        level,
        inflow: d?.clean.inflowCumecs ?? null,
        backcalc: d?.raw.inflow_derived_cumecs ?? null,
        outflow: d?.raw.outflow_cumecs ?? null,
        flags: d?.raw.inflow_derived_flags ?? [],
        storageMcm: level === null ? null : storageAt(curve, level),
      });
    }
  }

  const last = points.filter((p) => p.level !== null).at(-1);
  if (!last || last.level === null) return { latest: null, points, removedLevels };
  const { raw, clean } = byDay.get(last.date)!;
  const prev = points.find((p) => p.date === addDays(last.date, -1));
  const storage = clean.storageMcm ?? last.storageMcm;
  const full = storageAt(curve, reference.levels.frl);
  return {
    points,
    removedLevels,
    latest: {
      day: last.date,
      levelM: last.level,
      levelChangeM: prev?.level == null ? null : last.level - prev.level,
      storageMcm: storage,
      storageProvenance: clean.storageMcm !== null ? "measured" : storage === null ? "missing" : "derived",
      pctLive: storage === null || full === null ? null : (storage / full) * 100,
      inflowMeasured: clean.inflowCumecs,
      inflowReportedZero: raw.inflow_measured_cumecs === 0,
      inflowDerived: raw.inflow_derived_cumecs,
      flags: raw.inflow_derived_flags ?? [],
      outflow: raw.outflow_cumecs,
      belowFrlM: reference.levels.frl - last.level,
    },
  };
}

/** Water season: 1 June to 31 May. */
export function seasonStart(day: string): string {
  const [y, m] = day.split("-").map(Number);
  return `${m! >= 6 ? y : y! - 1}-06-01`;
}
