/**
 * Koyna dam-foot river outlet conduit: pressurised-flow CAPACITY at a reservoir level.
 *
 * DERIVED, design-based, UNVALIDATED. This is an upper bound used to check whether a FOL release
 * figure is physically plausible; it is NOT an estimate of the actual release. Never present it as measured.
 *
 * Model: full circular conduit, free outfall at the centreline, entrance loss + Darcy friction (f from
 * Manning: f = 8 g n² / R^(1/3)) + 1.0 velocity head at exit:
 *   Q = A · sqrt(2g (level − z) / (K_entr + f·L/D + 1)),  z = outletM + D/2.
 * Below inletM + D the conduit is not pressurised and the formula does not apply, so it throws.
 *
 * Units: m, m³/s. Out-of-range or non-finite input throws RangeError (never clamped).
 */
import { HYDRAULICS_METHOD_VERSION, type HydraulicsParams } from "./spillway.js";

export function outletCapacity(levelM: number, p: HydraulicsParams): { dischargeCumecs: number; methodVersion: "hyd-1.0"; label: "derived" } {
  const o = p.outlet;
  const lo = o.inletM + o.diameterM;
  const hi = p.spillway.topOfBundM;
  if (!Number.isFinite(levelM) || levelM < lo || levelM > hi) {
    throw new RangeError(`outlet: level ${levelM} m outside ${lo}–${hi} m`);
  }
  const D = o.diameterM;
  const A = Math.PI * D * D / 4;
  const R = D / 4;
  const f = 8 * p.g * o.manningN * o.manningN / R ** (1 / 3);
  const z = o.outletM + D / 2;
  const q = A * Math.sqrt(2 * p.g * (levelM - z) / (o.entranceK + f * o.lengthM / D + 1));
  return { dischargeCumecs: q, methodVersion: HYDRAULICS_METHOD_VERSION, label: "derived" };
}
