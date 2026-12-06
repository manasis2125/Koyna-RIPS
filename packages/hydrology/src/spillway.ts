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
  /** Segments of data/reference/koyna_reservoir_curve.csv: below deadStorageBelowM estimated, above extrapolatedAboveM extrapolated. */
  reservoirCurve: { source: string; deadStorageBelowM: number; extrapolatedAboveM: number };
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

function positive(v: number, key: string, name: string): number {
  if (!(v > 0)) throw new RangeError(`hydraulics params: ${name}.${key} must be > 0, got ${v}`);
  return v;
}

/** Validate the parameter JSON (data/reference/koyna_hydraulics.json): numeric fields must be finite and physically valid. */
export function loadHydraulicsParams(json: unknown): HydraulicsParams {
  const r = obj(json, "root");
  const s = obj(r.spillway, "spillway"), o = obj(r.outlet, "outlet"), h = obj(r.powerhouse, "powerhouse"), c = obj(r.reservoirCurve, "reservoirCurve");
  const pos = (x: Record<string, unknown>, key: string, name: string) => positive(num(x, key, name), key, name);
  const gates = num(s, "gates", "spillway");
  if (!Number.isInteger(gates) || gates <= 0) throw new RangeError(`hydraulics params: spillway.gates must be a positive integer, got ${gates}`);
  const params: HydraulicsParams = {
    methodVersion: str(r, "methodVersion", "root"),
    g: pos(r, "g", "root"),
    spillway: {
      source: str(s, "source", "spillway"),
      crestM: num(s, "crestM", "spillway"), gates,
      gateWidthM: pos(s, "gateWidthM", "spillway"), gateHeightM: pos(s, "gateHeightM", "spillway"),
      designDischargeCumecs: pos(s, "designDischargeCumecs", "spillway"), designHeadM: pos(s, "designHeadM", "spillway"),
      gateCd: pos(s, "gateCd", "spillway"), topOfBundM: num(s, "topOfBundM", "spillway"),
    },
    outlet: {
      source: str(o, "source", "outlet"),
      inletM: num(o, "inletM", "outlet"), outletM: num(o, "outletM", "outlet"), diameterM: pos(o, "diameterM", "outlet"),
      lengthM: pos(o, "lengthM", "outlet"), manningN: pos(o, "manningN", "outlet"), entranceK: num(o, "entranceK", "outlet"),
    },
    powerhouse: { source: str(h, "source", "powerhouse"), muPerMcm: pos(h, "muPerMcm", "powerhouse") },
    reservoirCurve: {
      source: str(c, "source", "reservoirCurve"),
      deadStorageBelowM: num(c, "deadStorageBelowM", "reservoirCurve"), extrapolatedAboveM: num(c, "extrapolatedAboveM", "reservoirCurve"),
    },
  };
  if (params.outlet.entranceK < 0) throw new RangeError(`hydraulics params: outlet.entranceK must be >= 0, got ${params.outlet.entranceK}`);
  const top = params.spillway.topOfBundM;
  if (!(params.spillway.crestM < top)) throw new RangeError(`hydraulics params: spillway.crestM ${params.spillway.crestM} must be < spillway.topOfBundM ${top}`);
  if (!(params.outlet.inletM + params.outlet.diameterM < top)) {
    throw new RangeError(`hydraulics params: outlet.inletM + outlet.diameterM ${params.outlet.inletM + params.outlet.diameterM} must be < spillway.topOfBundM ${top}`);
  }
  const rc = params.reservoirCurve;
  if (!(rc.deadStorageBelowM < rc.extrapolatedAboveM)) {
    throw new RangeError(`hydraulics params: reservoirCurve.deadStorageBelowM ${rc.deadStorageBelowM} must be < extrapolatedAboveM ${rc.extrapolatedAboveM}`);
  }
  return params;
}

export interface SpillwayResult {
  dischargeCumecs: number;
  perGate: { opening: number; regime: "closed" | "free" | "orifice"; dischargeCumecs: number }[];
  methodVersion: "hyd-1.0";
  label: "derived";
  validated: false;
}

/** Weir coefficient C in Q = C·b·H^1.5 such that all gates reproduce the design discharge at the design head. */
export function freeFlowCoefficient(p: HydraulicsParams): number {
  const s = p.spillway;
  return s.designDischargeCumecs / (s.gates * s.gateWidthM * s.designHeadM ** 1.5);
}

/**
 * Discharge through the radial gates at a reservoir level.
 * Per gate, H = level − crest: gate open to or above the water surface (opening ≥ gate height or ≥ H)
 * is free weir flow; otherwise the smaller of free flow and the orifice formula governs.
 *
 * Q is continuous and non-decreasing in level for a fixed opening. It is continuous in opening for
 * heads below about 10.5 m. Above that, "opening = gate height means fully raised = free flow" is a
 * stated convention, which gives an upward step at a = 9 m (about 2.7 % per gate at MWL 661.337 m,
 * about 18 % at 664.4 m). Unvalidated: there are no gate records to check it against.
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
  return { dischargeCumecs: perGate.reduce((t, g) => t + g.dischargeCumecs, 0), perGate, methodVersion: HYDRAULICS_METHOD_VERSION, label: "derived", validated: false };
}
