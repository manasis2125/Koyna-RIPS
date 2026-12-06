/**
 * Level-pool (storage) routing through the Koyna spillway, fixed releases and evaporation.
 *
 * DERIVED, unvalidated: outflow comes from the design-based spillway rating, so results are never
 * "measured". Units: m, MCM, km², m³/s, mm. 1 mm × 1 km² = 1e-3 MCM; m³/s × h × 3600 / 1e6 = MCM.
 *
 * Why implicit: outflow and surface area are evaluated at the END-of-step level, which keeps the
 * scheme stable for stiff spillway flow at hourly steps. Why bisection: the end-of-step balance
 *   F(S1) = S1 − S0 − (I − Qspill(h(S1)) − Qfixed)·dt·3600/1e6 + E·1e-3·A(h(S1))
 * is non-decreasing in S1 (spill and area grow with level), so bisection is exact, needs no
 * derivatives and cannot overshoot. The iteration rule is fixed so the Python port reproduces it.
 *
 * Mass must close: a step whose residual exceeds 1e-6 MCM throws; nothing is clipped.
 */
import type { EacCurve } from "./eac.js";
import { HYDRAULICS_METHOD_VERSION, spillwayDischarge, type HydraulicsParams } from "./spillway.js";

export interface RoutingStepInput {
  /** m³/s; may be negative (back-calculated inflow), which is flagged elsewhere, not here. */
  inflowCumecs: number;
  gateOpeningsM: readonly number[];
  /** m³/s, must be >= 0. Lumps outlet and powerhouse releases (spec §5.4 lists them separately; separate reporting is deferred to the forecast pipeline). */
  fixedReleaseCumecs: number;
  /** Evaporation DEPTH over the step in mm (not per day), must be >= 0. */
  evaporationMm: number;
}

/** Classify a level against the reservoir-curve source segments (below dead-storage bound, fitted, extrapolated above). */
export function curveSegment(levelM: number, p: HydraulicsParams): RoutingStepResult["curveSegment"] {
  if (levelM < p.reservoirCurve.deadStorageBelowM) return "estimated_dead_storage";
  if (levelM > p.reservoirCurve.extrapolatedAboveM) return "extrapolated";
  return "fitted";
}

export interface RoutingStepResult {
  levelM: number;
  storageMcm: number;
  areaKm2: number;
  spillCumecs: number;
  fixedReleaseCumecs: number;
  evaporationMcm: number;
  closureMcm: number;
  /** Which part of the reservoir curve the end-of-step level falls on; "extrapolated" levels are not from a fitted curve. */
  curveSegment: "estimated_dead_storage" | "fitted" | "extrapolated";
}

const CLOSURE_TOL_MCM = 1e-6;
const BISECT_TOL_MCM = 1e-10;

export function routeLevelPool(
  startLevelM: number,
  steps: readonly RoutingStepInput[],
  dtHours: number,
  curve: EacCurve,
  p: HydraulicsParams,
): { steps: RoutingStepResult[]; methodVersion: typeof HYDRAULICS_METHOD_VERSION; label: "derived"; validated: false } {
  if (!Number.isFinite(dtHours) || dtHours <= 0) throw new RangeError(`routing: dtHours ${dtHours} must be finite and > 0`);
  if (steps.length === 0) throw new RangeError("routing: no steps");
  if (!Number.isFinite(startLevelM) || startLevelM < curve.minElevation || startLevelM > curve.maxElevation) {
    throw new RangeError(`routing: start level ${startLevelM} m outside curve ${curve.minElevation}–${curve.maxElevation} m`);
  }
  const dtS = dtHours * 3600;
  const loS = curve.rows[0]!.capacity, hiS = curve.rows.at(-1)!.capacity;
  const out: RoutingStepResult[] = [];
  let s0 = curve.capacityAt(startLevelM);

  steps.forEach((st, i) => {
    for (const [k, v] of [["inflowCumecs", st.inflowCumecs], ["fixedReleaseCumecs", st.fixedReleaseCumecs], ["evaporationMm", st.evaporationMm]] as const) {
      if (!Number.isFinite(v)) throw new RangeError(`routing step ${i}: ${k} ${v} is not finite`);
    }
    if (st.fixedReleaseCumecs < 0) throw new RangeError(`routing step ${i}: fixedReleaseCumecs ${st.fixedReleaseCumecs} must be >= 0`);
    if (st.evaporationMm < 0) throw new RangeError(`routing step ${i}: evaporationMm ${st.evaporationMm} must be >= 0`);
    if (st.gateOpeningsM.some((a) => !Number.isFinite(a))) throw new RangeError(`routing step ${i}: gate opening not finite`);

    const spillAt = (s: number): { q: number; h: number } => {
      const h = curve.elevationAt(s);
      try {
        return { q: spillwayDischarge(h, st.gateOpeningsM, p).dischargeCumecs, h };
      } catch (e) {
        throw new RangeError(`routing step ${i}: ${(e as Error).message}`);
      }
    };
    const F = (s: number): number => {
      const { q, h } = spillAt(s);
      return s - s0 - ((st.inflowCumecs - q - st.fixedReleaseCumecs) * dtS) / 1e6 + st.evaporationMm * 1e-3 * curve.areaAt(h);
    };

    if (F(hiS) < 0) throw new RangeError(`routing step ${i}: level would exceed curve top ${curve.maxElevation} m`);
    if (F(loS) > 0) throw new RangeError(`routing step ${i}: storage would fall below curve bottom ${curve.minElevation} m`);
    let lo = loS, hi = hiS;
    do {
      const mid = (lo + hi) / 2;
      if (F(mid) > 0) hi = mid; else lo = mid;
    } while (hi - lo >= BISECT_TOL_MCM);
    const s1 = (lo + hi) / 2;

    const { q: spill, h: level } = spillAt(s1);
    const area = curve.areaAt(level);
    const evapMcm = st.evaporationMm * 1e-3 * area;
    const closure = s1 - s0 - ((st.inflowCumecs - spill - st.fixedReleaseCumecs) * dtS) / 1e6 + evapMcm;
    if (!(Math.abs(closure) < CLOSURE_TOL_MCM)) throw new RangeError(`routing step ${i}: mass balance did not close (${closure} MCM)`);
    out.push({ levelM: level, storageMcm: s1, areaKm2: area, spillCumecs: spill, fixedReleaseCumecs: st.fixedReleaseCumecs, evaporationMcm: evapMcm, closureMcm: closure, curveSegment: curveSegment(level, p) });
    s0 = s1;
  });
  return { steps: out, methodVersion: HYDRAULICS_METHOD_VERSION, label: "derived", validated: false };
}
