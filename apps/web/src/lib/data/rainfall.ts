import "server-only";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const CALIBRATED_RAIN_MULTIPLIER = 1.4918271611568414;

export interface UnitRainSeries {
  unit: string;
  weight: number;
  days: { date: string; rawMm: number; correctedMm: number }[];
  totalCorrectedMm: number;
  peakCorrectedMm: number;
}

export interface CatchmentRainfallData {
  dates: string[];
  catchmentCorrectedMm: number[];
  units: UnitRainSeries[];
  modifiedAt: string;
}

const resolveData = (rel: string) =>
  [path.resolve(process.cwd(), "../../data", rel), path.resolve(process.cwd(), "data", rel)].find((p) => existsSync(p));

export function loadUnitRainfallWindow(fromDate: string, toDate: string): CatchmentRainfallData | null {
  const rainFile = resolveData("forcing/ecmwf_ifs_units_daily.csv");
  const weightFile = resolveData("forcing/unit_weights.csv");
  if (!rainFile) return null;

  const weights = new Map<string, number>();
  if (weightFile) {
    const wLines = readFileSync(weightFile, "utf8").trim().split(/\r?\n/);
    for (const line of wLines.slice(1)) {
      const [unit, , , areaKm2] = line.split(",");
      if (unit) weights.set(unit, Number(areaKm2) || 1);
    }
  }

  const totalW = [...weights.values()].reduce((s, v) => s + v, 0) || 1;
  const byUnit = new Map<string, { date: string; rawMm: number; correctedMm: number }[]>();
  const byDateWeighted = new Map<string, number>();

  const lines = readFileSync(rainFile, "utf8").trim().split(/\r?\n/);
  for (const line of lines.slice(1)) {
    const comma1 = line.indexOf(",");
    const date = line.slice(0, comma1);
    if (date < fromDate || date > toDate) continue;
    const rest = line.slice(comma1 + 1).split(",");
    const unit = rest[0]!;
    const rawMm = Number(rest[1]);
    if (!Number.isFinite(rawMm)) continue;
    const correctedMm = rawMm * CALIBRATED_RAIN_MULTIPLIER;

    let arr = byUnit.get(unit);
    if (!arr) {
      arr = [];
      byUnit.set(unit, arr);
    }
    arr.push({ date, rawMm, correctedMm });

    const w = (weights.get(unit) ?? 1) / totalW;
    byDateWeighted.set(date, (byDateWeighted.get(date) ?? 0) + correctedMm * w);
  }

  const dates = [...byDateWeighted.keys()].sort();
  const catchmentCorrectedMm = dates.map((d) => byDateWeighted.get(d) ?? 0);

  const units: UnitRainSeries[] = [...byUnit.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([unit, days]) => {
      days.sort((a, b) => a.date.localeCompare(b.date));
      const totalCorrectedMm = days.reduce((s, d) => s + d.correctedMm, 0);
      const peakCorrectedMm = days.reduce((m, d) => Math.max(m, d.correctedMm), 0);
      return {
        unit,
        weight: (weights.get(unit) ?? 0) / totalW,
        days,
        totalCorrectedMm,
        peakCorrectedMm,
      };
    });

  return {
    dates,
    catchmentCorrectedMm,
    units,
    modifiedAt: statSync(rainFile).mtime.toISOString(),
  };
}
