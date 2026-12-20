/**
 * Dam constants and the mass-consistent reservoir curve.
 *
 * Single source of truth is `data/reference/` in the repository root, not a copy in this app: the same
 * numbers feed the Worker, the Python models and the frontend, so they cannot drift. If the files are
 * absent (for example a frontend-only deploy) every accessor returns null and the UI shows an honest
 * "reference data unavailable" state instead of inventing values.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildLake, type LakeModel } from "./lake.js";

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

/**
 * The mass-consistent curve, sorted by level. `storageMcm` is LIVE storage (above MDDL), from `capacity_mcm`: the same
 * datum as the official table and CWC's STR (DATA_INVENTORY item 5). Gross storage would add the dead storage.
 */
export function getCurve(): CurvePoint[] | null {
  if (curveCache !== undefined) return curveCache;
  const dir = referenceDir();
  if (!dir) return (curveCache = null);
  const file = path.join(dir, "koyna_reservoir_curve.csv");
  if (!existsSync(file)) return (curveCache = null);
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const points: CurvePoint[] = [];
  for (const line of lines.slice(1)) {
    const [level, capacity, area] = line.split(",");
    const levelM = Number(level);
    const storageMcm = Number(capacity);
    const areaKm2 = Number(area);
    if (Number.isFinite(levelM) && Number.isFinite(storageMcm) && Number.isFinite(areaKm2)) {
      points.push({ levelM, storageMcm, areaKm2 });
    }
  }
  points.sort((a, b) => a.levelM - b.levelM);
  return (curveCache = points);
}

export interface OfficialEacPoint {
  levelM: number;
  capacityMcm: number;
  areaKm2: number;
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

let lakeCache: LakeModel | null | undefined;

/** Curves, spread by level and dam sizes for the lake panel and the 3D map. */
export function getLake(): LakeModel | null {
  if (lakeCache !== undefined) return lakeCache;
  const dir = referenceDir(), curve = getCurve(), table = getOfficialEac(), spreadFile = dir && path.join(dir, "koyna_lake_spread.csv");
  if (!dir || !curve || !table || !spreadFile || !existsSync(spreadFile)) return (lakeCache = null);
  const json = (name: string) => JSON.parse(readFileSync(path.join(dir, name), "utf8"));
  const raw = json("koyna_salient_features.json");
  const spread = readFileSync(spreadFile, "utf8").trim().split(/\r?\n/).slice(1).map((l) => { const [level, area] = l.split(",").map(Number); return { level: level!, area: area! }; });
  return (lakeCache = buildLake(curve, table, spread, json("koyna_hydraulics.json"), {
    length_m: raw.dam.length_m, height_m: raw.dam.max_height_above_foundation_m, gross_mcm: raw.storage.gross_mcm, live_mcm: raw.storage.live_mcm, design_cumecs: raw.design_inflow_cumecs,
    foot_m: raw.levels_m.deepest_foundation, mddl: raw.levels_m.mddl, full: raw.levels_m.frl_cwc_ffs_operational, mwl: raw.levels_m.mwl,
  }));
}

/** A reference file as text. Callers must check the name against a fixed list first. */
export function referenceFile(name: string): string | null {
  const dir = referenceDir(), file = dir && path.join(dir, name);
  return file && existsSync(file) ? readFileSync(file, "utf8") : null;
}
