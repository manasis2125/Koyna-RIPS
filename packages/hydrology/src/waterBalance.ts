/**
 * Reservoir water balance — back-calculates inflow from observed level and releases.
 *
 *   I = ΔS/Δt + Q_out + E
 *
 *   ΔS   storage change between consecutive readings, from the area-consistent EAC curve
 *   Q_out mean total release over the interval (powerhouse + river/spillway + irrigation), m³/s
 *   E    evaporation loss = evaporation depth × mean water-spread area, converted to m³/s
 *
 * Convention: each observation's `outflowCumecs` and `evaporationMm` describe the interval
 * that ENDS at that observation's timestamp. The first observation therefore yields no inflow.
 */
import type { ReservoirCurves } from "./eac.js";
import { MCM_PER_TMC } from "./eac.js";

export interface ReservoirObservation {
  /** ISO 8601 timestamp of the level reading (e.g. "2025-07-15T08:00:00+05:30"). */
  time: string;
  levelM: number;
  /** Mean total outflow over the interval ending at `time`, m³/s. */
  outflowCumecs: number;
  /** Evaporation depth over the interval (lake/pan-corrected), mm. Optional; default 0. */
  evaporationMm?: number;
}

export type InflowFlag = "negative_inflow" | "time_gap" | "level_out_of_range" | "non_increasing_time";

export interface InflowResult {
  time: string;
  levelM: number;
  /** Official storage at this level (for display). */
  storageMcm: number | null;
  storageTmc: number | null;
  intervalHours: number | null;
  deltaStorageMcm: number | null;
  storageTermCumecs: number | null;
  outflowCumecs: number;
  evaporationCumecs: number | null;
  inflowCumecs: number | null;
  flags: InflowFlag[];
}

export interface BackCalcOptions {
  /** Expected spacing between readings in hours (24 for daily, 1 for hourly). */
  expectedIntervalHours?: number;
}

export function backCalculateInflow(
  observations: ReservoirObservation[],
  curves: ReservoirCurves,
  { expectedIntervalHours = 24 }: BackCalcOptions = {},
): InflowResult[] {
  const results: InflowResult[] = [];

  observations.forEach((obs, i) => {
    const flags: InflowFlag[] = [];
    const inRange = curves.official.inRange(obs.levelM);
    if (!inRange) flags.push("level_out_of_range");

    const storageMcm = inRange ? curves.official.capacityAt(obs.levelM) : null;
    const base: InflowResult = {
      time: obs.time,
      levelM: obs.levelM,
      storageMcm,
      storageTmc: storageMcm === null ? null : storageMcm / MCM_PER_TMC,
      intervalHours: null,
      deltaStorageMcm: null,
      storageTermCumecs: null,
      outflowCumecs: obs.outflowCumecs,
      evaporationCumecs: null,
      inflowCumecs: null,
      flags,
    };

    const prev = observations[i - 1];
    if (!prev) { results.push(base); return; }

    const dtSeconds = (Date.parse(obs.time) - Date.parse(prev.time)) / 1000;
    if (!(dtSeconds > 0)) { flags.push("non_increasing_time"); results.push(base); return; }
    base.intervalHours = dtSeconds / 3600;
    if (base.intervalHours > expectedIntervalHours * 1.5) flags.push("time_gap");

    if (!inRange || !curves.consistent.inRange(prev.levelM)) { results.push(base); return; }

    const c = curves.consistent;
    const deltaStorageMcm = c.capacityAt(obs.levelM) - c.capacityAt(prev.levelM);
    const meanAreaKm2 = (c.areaAt(obs.levelM) + c.areaAt(prev.levelM)) / 2;
    // mm × km² = 1e-3 m × 1e6 m² = 1e3 m³
    const evaporationM3 = (obs.evaporationMm ?? 0) * meanAreaKm2 * 1e3;

    base.deltaStorageMcm = deltaStorageMcm;
    base.storageTermCumecs = (deltaStorageMcm * 1e6) / dtSeconds;
    base.evaporationCumecs = evaporationM3 / dtSeconds;
    base.inflowCumecs = base.storageTermCumecs + obs.outflowCumecs + base.evaporationCumecs;
    // Kept as computed (not clipped): small negatives are gauge noise and must stay visible.
    if (base.inflowCumecs < 0) flags.push("negative_inflow");

    results.push(base);
  });

  return results;
}
