/** The lake at any level: storage, spread and what the dam could let out. Built on the server from data/reference/. */
import { loadHydraulicsParams, outletCapacity, spillwayDischarge } from "@koyna/hydrology";
import type { DamShape } from "./scene3d.js";

/** Levels the panel covers, m: lowest useful level to the highest flood level. */
export const LAKE_STEP_M = 0.5;
/** Below this the terrain model only shows the water surface of the survey day. */
export const MAPPED_FROM_M = 641;

export interface LakePoint {
  level: number;
  /** Live storage, million m³ (mass-consistent curve). */
  storage: number;
  /** Our corrected area, dV/dh, km². */
  area: number;
  /** The official table's area; null outside the table. */
  official: number | null;
  /** Free flow over the spillway with all gates fully raised, m³/s. */
  spill: number;
  /** Most the dam-foot outlet can carry, m³/s; null where the formula does not apply. */
  outlet: number | null;
}
export interface LakeModel {
  points: LakePoint[]; spread: { level: number; area: number }[];
  marks: { mddl: number; crest: number; full: number; mwl: number; top: number };
  liveAtFull: number; extrapolatedAbove: number; dam: DamShape;
  /** Published sizes, as shown. */
  facts: { label: string; value: number; digits: number; unit: string }[];
}

type Curve = { levelM: number; storageMcm: number; areaKm2: number }[];
type Table = { levelM: number; capacityMcm: number; areaKm2: number }[];

/** Straight line between the two neighbours; null outside the points. */
export function at<T extends { level: number }>(points: readonly T[], level: number, pick: (p: T) => number | null): number | null {
  const i = points.findIndex((p) => p.level >= level - 1e-9);
  if (i < 0 || (i === 0 && points[0]!.level > level + 1e-9)) return null;
  const b = points[i]!, a = points[Math.max(0, i - 1)]!, va = pick(a), vb = pick(b);
  if (vb === null || va === null) return Math.abs(b.level - level) < 1e-9 ? vb : null;
  return b.level === a.level ? vb : va + ((vb - va) * (level - a.level)) / (b.level - a.level);
}

export function buildLake(curve: Curve, table: Table, spread: { level: number; area: number }[], hydraulics: unknown, features: {
  length_m: number; height_m: number; foot_m: number; mddl: number; full: number; mwl: number; gross_mcm: number; live_mcm: number; design_cumecs: number;
}): LakeModel {
  const p = loadHydraulicsParams(hydraulics), s = p.spillway;
  const c = curve.map((r) => ({ level: r.levelM, storage: r.storageMcm, area: r.areaKm2 })), t = table.map((r) => ({ level: r.levelM, area: r.areaKm2 }));
  const levels = [features.mddl, s.crestM, features.full, features.mwl];
  for (let k = Math.ceil(features.mddl / LAKE_STEP_M); k * LAKE_STEP_M < features.mwl; k++) levels.push(k * LAKE_STEP_M);
  const open = Array.from({ length: s.gates }, () => s.gateHeightM);
  const points = [...new Set(levels)].sort((a, b) => a - b).map((level) => ({
    level, storage: at(c, level, (r) => r.storage)!, area: at(c, level, (r) => r.area)!, official: at(t, level, (r) => r.area),
    spill: spillwayDischarge(level, open, p).dischargeCumecs,
    outlet: level >= p.outlet.inletM + p.outlet.diameterM ? outletCapacity(level, p).dischargeCumecs : null,
  }));
  return {
    points, spread, marks: { mddl: features.mddl, crest: s.crestM, full: features.full, mwl: features.mwl, top: s.topOfBundM },
    liveAtFull: at(c, features.full, (r) => r.storage)!, extrapolatedAbove: p.reservoirCurve.extrapolatedAboveM,
    facts: [
      { label: "Height above the foundation", value: features.height_m, digits: 1, unit: "m" }, { label: "Length of the wall", value: features.length_m, digits: 0, unit: "m" },
      { label: "Top of the dam", value: s.topOfBundM, digits: 2, unit: "m" }, { label: "Highest flood level", value: features.mwl, digits: 2, unit: "m" },
      { label: "Full level", value: features.full, digits: 2, unit: "m" }, { label: "Spillway crest", value: s.crestM, digits: 2, unit: "m" },
      { label: "Lowest useful level", value: features.mddl, digits: 1, unit: "m" }, { label: `${s.gates} gates, each ${s.gateWidthM} m wide`, value: s.gateHeightM, digits: 0, unit: "m high" },
      { label: "Design flood through the spillway", value: s.designDischargeCumecs, digits: 0, unit: "m³/s" }, { label: "Design inflow", value: features.design_cumecs, digits: 0, unit: "m³/s" },
      { label: "Gross storage", value: features.gross_mcm, digits: 0, unit: "million m³" }, { label: "Live storage", value: features.live_mcm, digits: 0, unit: "million m³" },
    ],
    dam: { lengthM: features.length_m, topM: s.topOfBundM, footM: features.foot_m, crestM: s.crestM, gates: s.gates, gateWidthM: s.gateWidthM, gateHeightM: s.gateHeightM },
  };
}
