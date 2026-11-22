/**
 * Quality control for the daily FFS table. Raw data stays untouched on disk; this produces a cleaned copy
 * plus a list of what was removed and why.
 *
 * Rules (from inspecting 2016–2026 Koyna data, see docs/SOURCE_CWC_FFS.md):
 *  - level physically implausible (outside PLAUSIBLE_LEVEL_M) → removed as a typo (e.g. 200.438 m, 497.33 m)
 *  - level plausible but outside the EAC table → kept in the data, flagged "level_beyond_eac": these are real
 *    readings (June draw-down to ~618 m, levels just above 659.40 m) that need the curve extended
 *  - isolated level spike: a value that sits > SPIKE_M away from the line between its two neighbouring days
 *    while those neighbours agree with each other → removed (e.g. 626.641 m between 656.x days)
 *  - storage (STR) differing from EAC(level) by > STR_TOL_MCM → removed (only checked where the EAC covers the level)
 *  - inflow (FIN) = 0 is treated as "not computed": CWC reports 0 all through Dec–May even when the reservoir
 *    is falling, and on scattered monsoon days. It is set to null, not used as a true zero.
 */
import type { DailyRow } from "./types.js";
import type { EacCurve } from "./eac.js";

export const SPIKE_M = 1.0;
export const STR_TOL_MCM = 50;
/** Physically possible Koyna levels: well below the lowest sill to above MWL. */
export const PLAUSIBLE_LEVEL_M: [number, number] = [600, 662];

export interface QcIssue {
  date: string;
  field: keyof DailyRow;
  value: number;
  reason: "level_implausible" | "level_beyond_eac" | "level_spike" | "storage_mismatch" | "inflow_zero_not_computed";
  /** true if the value was removed from the cleaned rows; false if only flagged */
  removed: boolean;
}

const dayDiff = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

export function qcDaily(rows: DailyRow[], eac: EacCurve): { rows: DailyRow[]; issues: QcIssue[] } {
  const out = rows.map((r) => ({ ...r }));
  const issues: QcIssue[] = [];
  const drop = (r: DailyRow, field: keyof DailyRow, reason: QcIssue["reason"]) => {
    issues.push({ date: r.date, field, value: r[field] as number, reason, removed: true });
    (r[field] as number | null) = null;
  };

  const [minPlausible, maxPlausible] = PLAUSIBLE_LEVEL_M;
  for (const r of out) {
    if (r.levelM === null) continue;
    if (r.levelM < minPlausible || r.levelM > maxPlausible) drop(r, "levelM", "level_implausible");
    else if (!eac.inRange(r.levelM)) issues.push({ date: r.date, field: "levelM", value: r.levelM, reason: "level_beyond_eac", removed: false });
  }

  // spike test on consecutive-day triples (uses values already cleared of out-of-range typos)
  const withLevel = out.filter((r) => r.levelM !== null);
  const spikes: DailyRow[] = [];
  for (let i = 1; i < withLevel.length - 1; i++) {
    const a = withLevel[i - 1]!, b = withLevel[i]!, c = withLevel[i + 1]!;
    if (dayDiff(a.date, b.date) !== 1 || dayDiff(b.date, c.date) !== 1) continue;
    const mid = (a.levelM! + c.levelM!) / 2;
    if (Math.abs(b.levelM! - mid) > SPIKE_M && Math.abs(c.levelM! - a.levelM!) < SPIKE_M) spikes.push(b);
  }
  for (const r of spikes) drop(r, "levelM", "level_spike");

  for (const r of out) {
    if (r.storageMcm !== null && r.levelM !== null && eac.inRange(r.levelM) &&
        Math.abs(r.storageMcm - eac.capacityAt(r.levelM)) > STR_TOL_MCM) {
      drop(r, "storageMcm", "storage_mismatch");
    }
    if (r.inflowCumecs === 0) drop(r, "inflowCumecs", "inflow_zero_not_computed");
  }
  return { rows: out, issues };
}
