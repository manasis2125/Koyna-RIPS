/**
 * Koyna radial-gate spillway rating and hydraulics parameters.
 *
 * DERIVED, design-based, UNVALIDATED relation: the free-flow coefficient is back-fitted to the
 * design point in the salient features (5500 m³/s at 11.037 m head) and there are no gate-opening
 * records to check it against. Never present its output as measured.
 *
 * Units: m, m³/s. Out-of-range or non-finite input throws RangeError (never clamped or extrapolated).
 */

export const HYDRAULICS_METHOD_VERSION = "hyd-1.0" as const;

export interface HydraulicsParams {
  methodVersion: string;
  g: number;
  spillway: {
    source: string;
    crestM: number; gates: number; gateWidthM: number; gateHeightM: number;
    designDischargeCumecs: number; designHeadM: number; gateCd: number; topOfBundM: number;
  };
  outlet: {
    source: string;
    inletM: number; outletM: number; diameterM: number; lengthM: number; manningN: number; entranceK: number;
  };
  powerhouse: { source: string; muPerMcm: number };
}

function obj(v: unknown, name: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new TypeError(`hydraulics params: ${name} must be an object`);
  return v as Record<string, unknown>;
}
function num(o: Record<string, unknown>, key: string, name: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new TypeError(`hydraulics params: ${name}.${key} must be a finite number, got ${String(v)}`);
  return v;
}
function str(o: Record<string, unknown>, key: string, name: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new TypeError(`hydraulics params: ${name}.${key} must be a string`);
  return v;
}

/** Validate the parameter JSON (data/reference/koyna_hydraulics.json): every numeric field must be finite. */
export function loadHydraulicsParams(json: unknown): HydraulicsParams {
  const r = obj(json, "root");
  const s = obj(r.spillway, "spillway"), o = obj(r.outlet, "outlet"), h = obj(r.powerhouse, "powerhouse");
  return {
    methodVersion: str(r, "methodVersion", "root"),
    g: num(r, "g", "root"),
    spillway: {
      source: str(s, "source", "spillway"),
      crestM: num(s, "crestM", "spillway"), gates: num(s, "gates", "spillway"),
      gateWidthM: num(s, "gateWidthM", "spillway"), gateHeightM: num(s, "gateHeightM", "spillway"),
      designDischargeCumecs: num(s, "designDischargeCumecs", "spillway"), designHeadM: num(s, "designHeadM", "spillway"),
      gateCd: num(s, "gateCd", "spillway"), topOfBundM: num(s, "topOfBundM", "spillway"),
    },
    outlet: {
      source: str(o, "source", "outlet"),
      inletM: num(o, "inletM", "outlet"), outletM: num(o, "outletM", "outlet"), diameterM: num(o, "diameterM", "outlet"),
      lengthM: num(o, "lengthM", "outlet"), manningN: num(o, "manningN", "outlet"), entranceK: num(o, "entranceK", "outlet"),
    },
    powerhouse: { source: str(h, "source", "powerhouse"), muPerMcm: num(h, "muPerMcm", "powerhouse") },
  };
}

export interface SpillwayResult {
  dischargeCumecs: number;
  perGate: { opening: number; regime: "closed" | "free" | "orifice"; dischargeCumecs: number }[];
  methodVersion: "hyd-1.0";
}

/** Weir coefficient C in Q = C·b·H^1.5 such that all gates reproduce the design discharge at the design head. */
export function freeFlowCoefficient(p: HydraulicsParams): number {
  const s = p.spillway;
  return s.designDischargeCumecs / (s.gates * s.gateWidthM * s.designHeadM ** 1.5);
}

/**
 * Discharge through the radial gates at a reservoir level.
 * Per gate, H = level − crest: gate open to or above the water surface (opening ≥ gate height or ≥ H)
 * is free weir flow; otherwise the smaller of free flow and the orifice formula governs, which keeps
 * Q continuous and non-decreasing in opening.
 */
export function spillwayDischarge(levelM: number, openingsM: readonly number[], p: HydraulicsParams): SpillwayResult {
  const s = p.spillway;
  if (!Number.isFinite(levelM)) throw new RangeError(`spillway: level ${levelM} is not finite`);
  if (levelM > s.topOfBundM) throw new RangeError(`spillway: level ${levelM} m above top of bund ${s.topOfBundM} m`);
  if (openingsM.length !== s.gates) throw new RangeError(`spillway: expected ${s.gates} gate openings, got ${openingsM.length}`);
  for (const a of openingsM) {
    if (!Number.isFinite(a) || a < 0 || a > s.gateHeightM) {
      throw new RangeError(`spillway: opening ${a} m outside 0–${s.gateHeightM} m`);
    }
  }
  const C = freeFlowCoefficient(p);
  const b = s.gateWidthM;
  const head = levelM - s.crestM;
  const perGate = openingsM.map((opening) => {
    if (head <= 0) return { opening, regime: opening === 0 ? "closed" as const : "free" as const, dischargeCumecs: 0 };
    if (opening === 0) return { opening, regime: "closed" as const, dischargeCumecs: 0 };
    const free = C * b * head ** 1.5;
    if (opening >= s.gateHeightM || opening >= head) return { opening, regime: "free" as const, dischargeCumecs: free };
    const orifice = s.gateCd * b * opening * Math.sqrt(2 * p.g * (head - opening / 2));
    return orifice < free
      ? { opening, regime: "orifice" as const, dischargeCumecs: orifice }
      : { opening, regime: "free" as const, dischargeCumecs: free };
  });
  return { dischargeCumecs: perGate.reduce((t, g) => t + g.dischargeCumecs, 0), perGate, methodVersion: HYDRAULICS_METHOD_VERSION };
}
