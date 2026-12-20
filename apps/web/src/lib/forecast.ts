import type { ApiResult } from "./api.js";
import { istToday, daysBetween, num } from "./format.js";

/** Ensemble spread of the weather forecast; null when today's ensemble has not run. */
export interface Range { p10: number; p50: number; p90: number }
/** `/api/v1/forecast/latest`. The public response has no skill or past runs. */
export interface ForecastStep { cwc_day: string; lead_day: number; det: number | null; range?: Range | null }
export interface LevelStep {
  cwc_day: string;
  lead_day: number;
  level_m: number | null;
  flags?: string[] | null;
}
export interface ForecastRun {
  model: string;
  model_run_utc: string;
  issued_at: string;
  pipeline_version: string;
  flags: string[];
  current_release_cumecs: number | null;
}
export interface ForecastData {
  run: ForecastRun;
  inflow: ForecastStep[];
  /** Rain and evaporation are absent until the Worker that sends them is deployed. */
  rain?: ForecastStep[];
  rain_by_subbasin?: { code: string; steps: { cwc_day: string; rain_mm: number | null }[] }[];
  evaporation?: { cwc_day: string; evaporation_mm: number | null; evaporation_mcm: number | null }[];
  level: { current_release?: LevelStep[] | null; no_spill?: LevelStep[] | null } | null;
  level_unavailable_reason: string | null;
}
export interface ForecastMeta {
  disclaimer: string;
  authority: { name: string; url: string };
  issue_day: string | null;
  stale: boolean;
  stale_rule: string;
  frl_m: number;
  frl_source: string;
}
export type ForecastResult =
  | { ok: true; data: ForecastData | null; meta: ForecastMeta }
  | { ok: false; error: string };

/** The page reads these fields, so a response without them is treated as a failed call, not rendered half-empty. */
export function checkForecast(r: ApiResult<unknown>): ForecastResult {
  if (!r.ok) return r;
  const bad = { ok: false as const, error: "API returned an unexpected response" };
  const m = r.meta as unknown as Partial<ForecastMeta>;
  if (typeof m.disclaimer !== "string" || typeof m.authority?.url !== "string" || typeof m.frl_m !== "number") return bad;
  if (r.data === null) return { ok: true, data: null, meta: m as ForecastMeta };
  const d = r.data as Partial<ForecastData>;
  if (typeof d.run?.model_run_utc !== "string" || !Array.isArray(d.run.flags) || !Array.isArray(d.inflow)) return bad;
  return { ok: true, data: d as ForecastData, meta: m as ForecastMeta };
}

const LEVEL_WITHHELD = "CWC data is behind; the level forecast is withheld.";
const NOTICES: readonly [string, string][] = [
  ["missing_release", "No recent CWC release; only the no-release scenario is shown."],
  ["start_lag", LEVEL_WITHHELD],
  ["stale_start", LEVEL_WITHHELD],
  ["provisional_forcing", "Some recent rain is provisional."],
];

/** Plain words for run flags, without repeats. */
export function flagNotices(flags: readonly string[]): string[] {
  return [...new Set(NOTICES.filter(([f]) => flags.includes(f)).map(([, text]) => text))];
}

/** Age in IST days at render time; a cached response must not make an old run look new. */
export function staleInfo(meta: Pick<ForecastMeta, "issue_day" | "stale" | "stale_rule">, now: Date): { ageDays: number | null; stale: boolean } {
  if (meta.issue_day === null) return { ageDays: null, stale: false };
  const ageDays = daysBetween(meta.issue_day, istToday(now));
  const limit = /stale when > (\d+)/.exec(meta.stale_rule)?.[1];
  return { ageDays, stale: limit === undefined ? meta.stale : ageDays > Number(limit) };
}

export type LevelCell = { kind: "value"; level: number; aboveFrl: boolean } | { kind: "none"; note: string };
export interface ForecastRow {
  day: string;
  inflow: number | null;
  inflowRange: Range | null;
  /** Catchment mean, mm. */
  rain: number | null;
  rainRange: Range | null;
  /** From the lake, mm. */
  evaporation: number | null;
  noRelease: LevelCell;
  currentRelease: LevelCell;
}

export function forecastRows(data: ForecastData): ForecastRow[] {
  const cell = (steps: LevelStep[] | null | undefined, day: string, missing: string): LevelCell => {
    if (data.level === null) return { kind: "none", note: "withheld: CWC data is behind" };
    const s = steps?.find((x) => x.cwc_day === day);
    return s && s.level_m !== null
      ? { kind: "value", level: s.level_m, aboveFrl: (s.flags ?? []).includes("above_frl") }
      : { kind: "none", note: steps?.length ? "no value" : missing };
  };
  const days = new Set([
    ...data.inflow.map((i) => i.cwc_day),
    ...(data.level?.no_spill ?? []).map((s) => s.cwc_day),
    ...(data.level?.current_release ?? []).map((s) => s.cwc_day),
  ]);
  const at = <T extends { cwc_day: string }>(s: T[] | undefined, day: string) => s?.find((x) => x.cwc_day === day);
  return [...days].sort().map((day) => ({
    day,
    inflow: at(data.inflow, day)?.det ?? null,
    inflowRange: at(data.inflow, day)?.range ?? null,
    rain: at(data.rain, day)?.det ?? null,
    rainRange: at(data.rain, day)?.range ?? null,
    evaporation: at(data.evaporation, day)?.evaporation_mm ?? null,
    noRelease: cell(data.level?.no_spill, day, "not available"),
    currentRelease: cell(data.level?.current_release, day, "not available: no recent CWC release"),
  }));
}

export const staleText = (ageDays: number | null): string =>
  ageDays === null ? "This forecast is old." : `This forecast is ${ageDays} day${ageDays === 1 ? "" : "s"} old.`;

/** A range in words; null when there is none to show. */
export function rangeText(r: Range | null, digits: number): string | null {
  if (!r) return null;
  const lo = num(r.p10, digits), hi = num(r.p90, digits);
  return lo === hi ? "no spread" : `${lo} to ${hi}`;
}

export const RANGE_NOTE =
  "The small figures are the range of 51 ECMWF ensemble runs: one run in ten is lower and one in ten higher. It covers the weather only, not errors in our river model, and has not been checked against a monsoon yet.";
export const NO_RANGE_NOTE = "No range yet: today's ensemble run has not arrived.";
export const WHAT_IF_NOTE =
  "The levels are what-if cases with all spillway gates closed, not a prediction of how the dam will be run. A level above the full reservoir level shows how much water would have to be released.";
