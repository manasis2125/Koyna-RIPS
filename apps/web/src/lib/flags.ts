/**
 * Plain-language text for every flag the derived inflow can carry. One map, used by the value card, the table
 * and the chart, so a raw token never reaches the public unexplained.
 *
 * Sources (keep in step):
 *  - packages/ingest/src/inflow.ts `computeInflow`: level_missing, outflow_missing, provisional, no_prior_day,
 *    plus the water-balance flags below.
 *  - packages/hydrology/src/waterBalance.ts `InflowFlag`: negative_inflow, time_gap, level_out_of_range,
 *    non_increasing_time.
 *  - packages/hydrology/src/qc.ts `QcIssue.reason`: level_implausible, level_beyond_eac, level_spike,
 *    storage_mismatch, inflow_zero_not_computed. wb-1.0 does not store these in the flags yet (a QC-removed level
 *    shows as level_missing), but they are explained here so a later method version cannot ship them raw.
 *
 * Text with digits lives here, not in .tsx (see scripts/no-hardcoded-numbers.mjs).
 */

/** caution: the value may be wrong or is unvalidated; info: context only (no alarm colour). */
export type FlagTone = "caution" | "info";

export interface FlagInfo {
  text: string;
  tone: FlagTone;
}

const GAP_WARNING =
  "The value may be unreliable: a missing day, or a typo next to one, distorts the water balance. Treat with caution.";

export const FLAG_TEXT: Readonly<Record<string, FlagInfo>> = {
  outflow_missing: {
    tone: "info",
    text: "No CWC outflow for this day, so the derived inflow cannot be computed. Left blank, not zero.",
  },
  level_missing: {
    tone: "info",
    text: "No usable CWC level for this day (not reported, or removed by our QC as a likely typo), so the derived inflow cannot be computed. Left blank, not zero.",
  },
  no_prior_day: {
    tone: "info",
    text: "No earlier day with both level and outflow in the computation window, so there is no storage change to work from. Left blank.",
  },
  provisional: {
    tone: "info",
    text: "The next day's level is not reported yet, so this value is provisional and may change.",
  },
  negative_inflow: {
    tone: "caution",
    text: "The computed inflow is below zero. Kept as computed, not clipped: usually gauge noise or a withdrawal CWC does not record (such as the western powerhouse draw).",
  },
  time_gap: {
    tone: "caution",
    text: `Spans one or more missing days, so this is an average over the gap and is not part of the validated comparison. ${GAP_WARNING}`,
  },
  level_out_of_range: {
    tone: "caution",
    text: "The level is outside the reservoir capacity table, so storage and the derived inflow cannot be computed reliably.",
  },
  non_increasing_time: {
    tone: "caution",
    text: "Readings are out of time order, so no inflow is computed for this step.",
  },
  level_spike: {
    tone: "caution",
    text: `A level reading jumped away from both neighbouring days and was removed by our QC as a likely typo. ${GAP_WARNING}`,
  },
  level_implausible: {
    tone: "caution",
    text: `A level reading outside the physically possible range for Koyna was removed by our QC as a likely typo. ${GAP_WARNING}`,
  },
  level_beyond_eac: {
    tone: "info",
    text: "The level is plausible but beyond the CWC capacity table; storage for it is outside the table.",
  },
  storage_mismatch: {
    tone: "caution",
    text: "CWC storage disagrees with the storage for the reported level, so our QC set the storage reading aside.",
  },
  inflow_zero_not_computed: {
    tone: "info",
    text: "CWC reports inflow (FIN) as 0 when it has not computed it (usually December to May); it is not a measured zero.",
  },
};

export interface FlagExplanation extends FlagInfo {
  flag: string;
  /** false for a token not in FLAG_TEXT: the raw token is shown as its own text, never hidden. */
  known: boolean;
}

/** Explanation for one flag; an unknown flag falls back to its raw token, styled as a caution. */
export function explainFlag(flag: string): FlagExplanation {
  const info = Object.hasOwn(FLAG_TEXT, flag) ? FLAG_TEXT[flag] : undefined;
  return info ? { flag, known: true, ...info } : { flag, known: false, text: flag, tone: "caution" };
}

/** Distinct flags present in the rows, in order of first appearance. */
export function flagsPresent(rows: Array<{ inflow_derived_flags: string[] | null }>): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const f of r.inflow_derived_flags ?? []) seen.add(f);
  return [...seen];
}

export const FLAGS_HEADING = "Flags explained";
export const FLAGS_KEPT_NOTE =
  "Flagged days are kept and shown, not hidden. The validated metrics for the derived inflow (monsoon NSE 0.87 daily, 0.95 on 3-day means, against CWC FIN) exclude time_gap days.";
export const FLAG_LEGEND = "Flagged derived value (hover a marker, or see the flags explained under the table)";
