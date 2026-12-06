/**
 * Koyna powerhouse water draw from CEA cumulative generation.
 *
 * DERIVED: draw (MCM) = ΔMU / muPerMcm. No head correction is applied (a constant MU per MCM
 * is used), so it is approximate. Never present it as measured.
 *
 * A decreasing counter (reset or data error) or non-finite input throws RangeError; it is never clamped.
 */
import { HYDRAULICS_METHOD_VERSION, type HydraulicsParams } from "./spillway.js";

export function powerhouseDraw(cumulativeMuPrev: number, cumulativeMuNow: number, p: HydraulicsParams): { drawMcm: number; methodVersion: "hyd-1.0"; label: "derived" } {
  if (!Number.isFinite(cumulativeMuPrev) || !Number.isFinite(cumulativeMuNow)) {
    throw new RangeError(`powerhouse: cumulative MU must be finite, got ${cumulativeMuPrev} and ${cumulativeMuNow}`);
  }
  if (cumulativeMuNow < cumulativeMuPrev) {
    throw new RangeError(`powerhouse: cumulative MU decreased from ${cumulativeMuPrev} to ${cumulativeMuNow} (counter reset or data error)`);
  }
  return { drawMcm: (cumulativeMuNow - cumulativeMuPrev) / p.powerhouse.muPerMcm, methodVersion: HYDRAULICS_METHOD_VERSION, label: "derived" };
}
