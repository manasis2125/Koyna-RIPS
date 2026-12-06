import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Basin {
  name: string;
  basinId: number;
  areaKm2: number;
}

export interface GisSummary {
  basins: Basin[];
  catchmentKm2: number | null;
  streamCount: number | null;
}

const CANDIDATES = [
  path.resolve(process.cwd(), "../../data/gis/web"),
  path.resolve(process.cwd(), "data/gis/web"),
];

export function loadGisSummary(): GisSummary | null {
  const dir = CANDIDATES.find((d) => existsSync(path.join(d, "koyna_subbasins.geojson")));
  if (!dir) return null;
  try {
    const fc = JSON.parse(readFileSync(path.join(dir, "koyna_subbasins.geojson"), "utf8")) as {
      features: { properties: { name: string; basinid: number; area_km2: number } }[];
    };
    const summaryPath = path.join(dir, "summary.json");
    const summary = existsSync(summaryPath)
      ? (JSON.parse(readFileSync(summaryPath, "utf8")) as { catchment_area_km2?: number; streams_ge_1km2?: { features?: number } })
      : {};
    return {
      basins: fc.features.map((f) => ({ name: f.properties.name, basinId: f.properties.basinid, areaKm2: f.properties.area_km2 })),
      catchmentKm2: summary.catchment_area_km2 ?? null,
      streamCount: summary.streams_ge_1km2?.features ?? null,
    };
  } catch {
    return null;
  }
}
