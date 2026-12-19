/**
 * Dam constants and the mass-consistent reservoir curve.
 *
 * Single source of truth is `data/reference/` in the repository root, not a copy in this app: the same
 * numbers feed the Worker, the Python models and the frontend, so they cannot drift. If the files are
 * absent (for example a frontend-only deploy) every accessor returns null and the UI shows an honest
 * "reference data unavailable" state instead of inventing values.
 */
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface KoynaReference {
  dam: { name: string; reservoir: string; location: string };
  catchmentAreaKm2: number;
  storage: { grossMcm: number; liveMcm: number; deadMcm: number };
  levels: { frl: number; mwl: number; mddl: number; spillwayCrest: number; topOfBund: number };
}

interface RawReference {
  dam: { name: string; reservoir: string; location: string };
  catchment_area_km2: number;
  storage: { gross_mcm: number; live_mcm: number; dead_mcm: number };
  levels_m: {
    frl_cwc_ffs_operational: number;
    mwl: number;
    mddl: number;
    spillway_crest: number;
    top_of_bund: number;
  };
}

export interface CurvePoint {
  levelM: number;
  storageMcm: number;
  areaKm2: number;
}

const CANDIDATES = [
  path.resolve(process.cwd(), "../../data/reference"),
  path.resolve(process.cwd(), "data/reference"),
];

function referenceDir(): string | null {
  for (const dir of CANDIDATES) {
    if (existsSync(path.join(dir, "koyna_salient_features.json"))) return dir;
  }
  return null;
}

let referenceCache: KoynaReference | null | undefined;

export function getReference(): KoynaReference | null {
  if (referenceCache !== undefined) return referenceCache;
  const dir = referenceDir();
  if (!dir) return (referenceCache = null);
  const raw = JSON.parse(readFileSync(path.join(dir, "koyna_salient_features.json"), "utf8")) as RawReference;
  referenceCache = {
    dam: { name: raw.dam.name, reservoir: raw.dam.reservoir, location: raw.dam.location },
    catchmentAreaKm2: raw.catchment_area_km2,
    storage: { grossMcm: raw.storage.gross_mcm, liveMcm: raw.storage.live_mcm, deadMcm: raw.storage.dead_mcm },
    levels: {
      frl: raw.levels_m.frl_cwc_ffs_operational,
      mwl: raw.levels_m.mwl,
      mddl: raw.levels_m.mddl,
      spillwayCrest: raw.levels_m.spillway_crest,
      topOfBund: raw.levels_m.top_of_bund,
    },
  };
  return referenceCache;
}

let curveCache: CurvePoint[] | null | undefined;

/** The mass-consistent curve, sorted by level. `gross_mcm` is total storage above the dead-storage datum. */
export function getCurve(): CurvePoint[] | null {
  if (curveCache !== undefined) return curveCache;
  const dir = referenceDir();
  if (!dir) return (curveCache = null);
  const file = path.join(dir, "koyna_reservoir_curve.csv");
  if (!existsSync(file)) return (curveCache = null);
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const points: CurvePoint[] = [];
  for (const line of lines.slice(1)) {
    const [level, , area, gross] = line.split(",");
    const levelM = Number(level);
    const storageMcm = Number(gross);
    const areaKm2 = Number(area);
    if (Number.isFinite(levelM) && Number.isFinite(storageMcm) && Number.isFinite(areaKm2)) {
      points.push({ levelM, storageMcm, areaKm2 });
    }
  }
  points.sort((a, b) => a.levelM - b.levelM);
  return (curveCache = points);
}

/** Storage (MCM) at a level, linearly interpolated. Null outside the fitted range — never extrapolated. */
export function storageAtLevel(levelM: number): number | null {
  const curve = getCurve();
  if (!curve || curve.length < 2) return null;
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  if (levelM < first.levelM || levelM > last.levelM) return null;
  let lo = 0;
  let hi = curve.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid]!.levelM <= levelM) lo = mid;
    else hi = mid;
  }
  const a = curve[lo]!;
  const b = curve[hi]!;
  const t = (levelM - a.levelM) / (b.levelM - a.levelM);
  return a.storageMcm + t * (b.storageMcm - a.storageMcm);
}

/** Area (km²) at a level, linearly interpolated. */
export function areaAtLevel(levelM: number): number | null {
  const curve = getCurve();
  if (!curve || curve.length < 2) return null;
  const first = curve[0]!;
  const last = curve[curve.length - 1]!;
  if (levelM < first.levelM || levelM > last.levelM) return null;
  let lo = 0;
  let hi = curve.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (curve[mid]!.levelM <= levelM) lo = mid;
    else hi = mid;
  }
  const a = curve[lo]!;
  const b = curve[hi]!;
  const t = (levelM - a.levelM) / (b.levelM - a.levelM);
  return a.areaKm2 + t * (b.areaKm2 - a.areaKm2);
}

export interface OfficialEacPoint {
  levelM: number;
  capacityMcm: number;
  areaKm2: number;
}

export interface HydraulicsConfig {
  methodVersion: string;
  g: number;
  spillway: {
    source: string;
    crestM: number;
    gates: number;
    gateWidthM: number;
    gateHeightM: number;
    designDischargeCumecs: number;
    designHeadM: number;
    gateCd: number;
    topOfBundM: number;
  };
  outlet: {
    source: string;
    inletM: number;
    outletM: number;
    diameterM: number;
    lengthM: number;
    manningN: number;
    entranceK: number;
  };
  powerhouse: {
    source: string;
    muPerMcm: number;
  };
  reservoirCurve: {
    source: string;
    deadStorageBelowM: number;
    extrapolatedAboveM: number;
  };
}

let eacCache: OfficialEacPoint[] | null | undefined;

export function getOfficialEac(): OfficialEacPoint[] | null {
  if (eacCache !== undefined) return eacCache;
  const dir = referenceDir();
  if (!dir) return (eacCache = null);
  const file = path.join(dir, "koyna_eac.csv");
  if (!existsSync(file)) return (eacCache = null);
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const points: OfficialEacPoint[] = [];
  for (const line of lines.slice(1)) {
    const [level, cap, area] = line.split(",");
    const levelM = Number(level);
    const capacityMcm = Number(cap);
    const areaKm2 = Number(area);
    if (Number.isFinite(levelM) && Number.isFinite(capacityMcm) && Number.isFinite(areaKm2)) {
      points.push({ levelM, capacityMcm, areaKm2 });
    }
  }
  points.sort((a, b) => a.levelM - b.levelM);
  return (eacCache = points);
}

let hydraulicsCache: HydraulicsConfig | null | undefined;

export function getHydraulicsConfig(): HydraulicsConfig | null {
  if (hydraulicsCache !== undefined) return hydraulicsCache;
  const dir = referenceDir();
  if (!dir) return (hydraulicsCache = null);
  const file = path.join(dir, "koyna_hydraulics.json");
  if (!existsSync(file)) return (hydraulicsCache = null);
  hydraulicsCache = JSON.parse(readFileSync(file, "utf8")) as HydraulicsConfig;
  return hydraulicsCache;
}
