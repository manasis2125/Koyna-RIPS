/** Rain and evaporation as the dashboard draws them, and the frames of the catchment map. */
import { addDays, daysBetween } from "./format.js";
import type { ForecastData } from "./forecast.js";

/** One bar. `lo` and `hi` only on forecast days. */
export interface DailyValue { day: string; value: number | null; forecast: boolean; lo?: number; hi?: number }

/** One entry per calendar day from the first row to `until`, so a missing day is a visible gap. */
export function calendar(rows: readonly { day: string; value: number | null }[], until: string): DailyValue[] {
  const first = rows[0]?.day;
  if (!first) return [];
  const by = new Map(rows.map((r) => [r.day, r.value]));
  return Array.from({ length: Math.max(0, daysBetween(first, until) + 1) }, (_, i) => {
    const day = addDays(first, i);
    return { day, value: by.get(day) ?? null, forecast: false };
  });
}

/** IMD's classes for 24-hour rain, lower edges in mm. */
export const RAIN_CLASSES = [
  { from: 0, label: "No rain" }, { from: 0.1, label: "Very light" }, { from: 2.5, label: "Light" }, { from: 15.6, label: "Moderate" },
  { from: 64.5, label: "Heavy" }, { from: 115.6, label: "Very heavy" }, { from: 204.5, label: "Extremely heavy" },
] as const;
/** Below this a day counts as dry (IMD "very light" starts here). */
export const WET_MM = RAIN_CLASSES[1].from;
export function rainClass(mm: number): number {
  let k = 0;
  RAIN_CLASSES.forEach((c, i) => { if (mm >= c.from) k = i; });
  return k;
}

export interface Unit { code: string; areaKm2: number }
export interface Frame { day: string; mm: Record<string, number | null> }
export interface MonsoonRain { start: string; factor: number; codes: string[]; mm: number[][] }

export const monsoonFrames = (m: MonsoonRain): Frame[] =>
  m.mm.map((row, i) => ({ day: addDays(m.start, i), mm: Object.fromEntries(m.codes.map((c, k) => [c, row[k]!])) }));

export function forecastFrames(d: ForecastData | null): Frame[] {
  const units = d?.rain_by_subbasin ?? [];
  const days = [...new Set(units.flatMap((u) => u.steps.map((s) => s.cwc_day)))].sort();
  return days.map((day) => ({ day, mm: Object.fromEntries(units.map((u) => [u.code, u.steps.find((s) => s.cwc_day === day)?.rain_mm ?? null])) }));
}

/** Area mean over all sub-basins; null if any has no value, so a partial sum never passes for the catchment. */
export function catchmentMean(f: Frame, units: readonly Unit[]): number | null {
  let sum = 0, area = 0;
  for (const u of units) {
    const v = f.mm[u.code];
    if (v === null || v === undefined) return null;
    sum += v * u.areaKm2;
    area += u.areaKm2;
  }
  return area ? sum / area : null;
}

/** Where a replay opens: the day whose rain differs most between sub-basins (most classes, then most rain). */
export function mostVaried(frames: readonly Frame[], means: readonly number[]): number {
  const classes = frames.map((f) => new Set(Object.values(f.mm).map((v) => rainClass(v ?? 0))).size);
  return frames.reduce((best, _, i) => (classes[i]! > classes[best]! || (classes[i] === classes[best] && means[i]! > means[best]!) ? i : best), 0);
}

export const LAYERS = [
  { key: "terrain", label: "Terrain", unit: "km²", digits: 1 },
  { key: "rain", label: "Rain", unit: "mm", digits: 1 },
  { key: "elevM", label: "Height", unit: "m", digits: 0 },
  { key: "slopeDeg", label: "Slope", unit: "°", digits: 1 },
  { key: "cn", label: "Runoff potential", unit: "", digits: 1 },
] as const;
export type LayerKey = (typeof LAYERS)[number]["key"];
export const LAYER_TEXT: Record<LayerKey, string> = {
  terrain: "The hills around the lake and every mapped river in them. Drag to turn it, or pick a sub-basin.",
  rain: "Rain in 24 hours over each of the 19 sub-basins.",
  elevM: "Mean height above sea level, from the Copernicus 30 m terrain model.",
  slopeDeg: "Mean steepness of the ground, from the Copernicus 30 m terrain model.",
  cn: "SCS curve number from soil and land cover. A higher number means more of the rain runs off quickly. The lake surface is left out.",
};
/** Equal steps between the lowest and the highest sub-basin, on classes 1 to 6 of the colour ramp. */
const STEPS = 6;
export function layerClass(v: number, min: number, max: number): number {
  return max > min ? 1 + Math.min(STEPS - 1, Math.floor(((v - min) / (max - min)) * STEPS)) : 1;
}
export const layerEdges = (min: number, max: number): number[] => Array.from({ length: STEPS }, (_, i) => min + ((max - min) * i) / STEPS);

/** Milliseconds a day stays on the map. */
export const PLAY_MS = { forecast: 1300, monsoon: 260 } as const;
/** Rain drops are drawn from this class ("Light") up. */
export const DROPS_FROM = 2;
/** million m³ in a day -> m³/s */
export const mcmPerDayToCumecs = (mcm: number): number => (mcm * 1e6) / 86_400;
/** The gauge day ends half an hour after the CWC day. */
export const GAUGE_NOTE = "24 hours to 08:30 IST";
