/**
 * Server-side client for the public Koyna RIFS API (Task 6). Reads API_BASE_URL on the server only.
 * Every failure becomes `{ ok: false, error }` with a short message that never contains the URL.
 */
import { checkForecast, type ForecastResult } from "./forecast.js";

export interface Meta {
  source: string;
  labels: Record<string, string>;
  method_version: string;
  generated_at: string;
  note: string;
  server_time?: string;
}

export interface DailyRow {
  day: string;
  level_m: number | null;
  storage_mcm: number | null;
  outflow_cumecs: number | null;
  inflow_measured_cumecs: number | null;
  inflow_derived_cumecs: number | null;
  qc_flag: string | null;
  method_version: string | null;
  inflow_derived_flags: string[] | null;
  updated_at: string | null;
}

export interface RainRow { day: string; rain_mm: number | null }
export interface EvaporationRow { day: string; evaporation_mm: number | null; evaporation_mcm: number | null }

export interface StatusRow {
  source: string;
  last_started_at: string | null;
  last_finished_at: string | null;
  last_status: string | null;
  last_ok_at: string | null;
  /** Counters of the latest run, without the per-day list. */
  last_counts: unknown;
  /** Number of IST days with inserted readings in the latest run. */
  days_touched: number | null;
  newest_obs_time: string | null;
  label: string | null;
}

export type ApiResult<T> = { ok: true; data: T; meta: Meta } | { ok: false; error: string };

/** Column order of `/api/v1/reservoir/daily` rows, used only when a CSV has no rows to take keys from. */
export const DAILY_COLUMNS: readonly (keyof DailyRow)[] = [
  "day", "level_m", "storage_mcm", "outflow_cumecs", "inflow_measured_cumecs",
  "inflow_derived_cumecs", "qc_flag", "method_version", "inflow_derived_flags", "updated_at",
];

export const FETCH_TIMEOUT_MS = 8000;

async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  const base = process.env.API_BASE_URL;
  if (!base) return { ok: false, error: "API not configured" };
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/+$/, "")}${path}`, {
      // Next would hand the first visitor after a quiet spell the previous, possibly days-old, response.
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    const name = e instanceof Error || e instanceof DOMException ? e.name : "";
    return { ok: false, error: name === "TimeoutError" || name === "AbortError" ? "API timed out" : "API unreachable" };
  }
  if (!res.ok) return { ok: false, error: `API error (HTTP ${res.status})` };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, error: "API returned invalid JSON" };
  }
  if (typeof body !== "object" || body === null || !("data" in body) || !("meta" in body)) {
    return { ok: false, error: "API returned an unexpected response" };
  }
  const b = body as { data: T; meta: Meta };
  return { ok: true, data: b.data, meta: b.meta };
}

function getRange<T>(path: string, from?: string, to?: string): Promise<ApiResult<T[]>> {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const qs = q.toString();
  return apiGet<T[]>(`/api/v1${path}${qs ? `?${qs}` : ""}`);
}

export const getDaily = (from?: string, to?: string) => getRange<DailyRow>("/reservoir/daily", from, to);
export const getRain = (from?: string, to?: string) => getRange<RainRow>("/rain/daily", from, to);
export const getEvaporation = (from?: string, to?: string) => getRange<EvaporationRow>("/evaporation/daily", from, to);

export function getLatest(): Promise<ApiResult<DailyRow | null>> {
  return apiGet<DailyRow | null>("/api/v1/reservoir/latest");
}

export function getStatus(): Promise<ApiResult<StatusRow[]>> {
  return apiGet<StatusRow[]>("/api/v1/status");
}

/** Latest public forecast, checked for the fields the page reads. */
export async function getForecast(): Promise<ForecastResult> {
  return checkForecast(await apiGet<unknown>("/api/v1/forecast/latest"));
}
