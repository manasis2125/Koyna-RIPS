import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Basin {
  name: string;
  basinId: number;
  areaKm2: number;
}

export interface ModelUnit {
  uid: number;
  code: string;
  order: number;
  drainsToCode: string;
  upstreamCodes: string;
  areaKm2: number;
  elevMinM: number;
  elevMeanM: number;
  elevMaxM: number;
  slopeMeanDeg: number;
  tcKirpichH: number;
  reachLengthKm: number;
  submergedFrlKm2: number;
  submergedFrlFrac: number;
  submergedAtLevelKm2: number | null;
}

export interface GisSummary {
  basins: Basin[];
  units: ModelUnit[];
  catchmentKm2: number | null;
  streamCount: number | null;
}

const resolveData = (rel: string) =>
  [path.resolve(process.cwd(), "../../data", rel), path.resolve(process.cwd(), "data", rel)].find((p) => existsSync(p));

function interpolateSubmergedByUnit(levelM: number | null): Map<string, number> {
  const out = new Map<string, number>();
  if (levelM === null) return out;
  const subFile = resolveData("gis/delineation/unit_submerged_area_by_level.csv");
  if (!subFile) return out;

  const lines = readFileSync(subFile, "utf8").trim().split(/\r?\n/);
  const headers = lines[0]!.split(",").slice(1);
  const rows = lines.slice(1).map((line) => {
    const cols = line.split(",").map(Number);
    return { level: cols[0]!, vals: cols.slice(1) };
  });
  if (rows.length === 0) return out;

  const clamped = Math.max(rows[0]!.level, Math.min(rows.at(-1)!.level, levelM));
  let lo = 0;
  let hi = rows.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.level <= clamped) lo = mid;
    else hi = mid;
  }
  const a = rows[lo]!;
  const b = rows[hi]!;
  const t = a.level === b.level ? 0 : (clamped - a.level) / (b.level - a.level);
  headers.forEach((code, idx) => {
    const va = a.vals[idx] ?? 0;
    const vb = b.vals[idx] ?? 0;
    out.set(code, va + t * (vb - va));
  });
  return out;
}

export function loadGisSummary(currentLevelM: number | null = null): GisSummary | null {
  const basinsFile = resolveData("gis/web/koyna_subbasins.geojson");
  const unitsFile = resolveData("gis/delineation/koyna_units_v2.geojson");
  if (!basinsFile && !unitsFile) return null;

  try {
    const basins: Basin[] = basinsFile
      ? (
          JSON.parse(readFileSync(basinsFile, "utf8")) as {
            features: { properties: { name: string; basinid: number; area_km2: number } }[];
          }
        ).features.map((f) => ({
          name: f.properties.name,
          basinId: f.properties.basinid,
          areaKm2: f.properties.area_km2,
        }))
      : [];

    const summaryPath = resolveData("gis/web/summary.json");
    const summary = summaryPath
      ? (JSON.parse(readFileSync(summaryPath, "utf8")) as {
          catchment_area_km2?: number;
          streams_ge_1km2?: { features?: number };
        })
      : {};

    const subAtLevel = interpolateSubmergedByUnit(currentLevelM);
    const units: ModelUnit[] = unitsFile
      ? (
          JSON.parse(readFileSync(unitsFile, "utf8")) as {
            features: {
              properties: {
                uid: number;
                code: string;
                order: number;
                drains_to_code: string;
                upstream_codes: string;
                area_km2: number;
                elev_min_m: number;
                elev_mean_m: number;
                elev_max_m: number;
                slope_mean_deg: number;
                tc_kirpich_h: number;
                reach_length_km: number;
                submerged_frl_km2: number;
                submerged_frl_frac: number;
              };
            }[];
          }
        ).features
          .map((f) => {
            const p = f.properties;
            return {
              uid: p.uid,
              code: p.code,
              order: p.order,
              drainsToCode: p.drains_to_code,
              upstreamCodes: p.upstream_codes,
              areaKm2: p.area_km2,
              elevMinM: p.elev_min_m,
              elevMeanM: p.elev_mean_m,
              elevMaxM: p.elev_max_m,
              slopeMeanDeg: p.slope_mean_deg,
              tcKirpichH: p.tc_kirpich_h,
              reachLengthKm: p.reach_length_km,
              submergedFrlKm2: p.submerged_frl_km2,
              submergedFrlFrac: p.submerged_frl_frac,
              submergedAtLevelKm2: subAtLevel.get(p.code) ?? null,
            };
          })
          .sort((a, b) => a.code.localeCompare(b.code))
      : [];

    return {
      basins,
      units,
      catchmentKm2: summary.catchment_area_km2 ?? null,
      streamCount: summary.streams_ge_1km2?.features ?? null,
    };
  } catch {
    return null;
  }
}
