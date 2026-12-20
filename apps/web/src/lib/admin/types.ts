/** Shapes of /api/v1/admin (apps/api/src/routes/admin.ts). */
export interface Cycle {
  kind: "ingest" | "forecast"; name: string; last_at: string; last_status: string; last_error: string | null;
  stuck: boolean; overdue: boolean; last_ok_at: string | null; runs_7d: number; failed_7d: number;
}
export interface Run {
  kind: "ingest" | "forecast"; id: number; name: string; started_at: string | null; finished_at: string | null;
  at: string; status: string; error: string | null; counts: Record<string, unknown> | null; version: string | null;
  model_run_utc: string | null; flags: string[] | null; stuck: boolean;
}
export interface RunDetail {
  run: { id: number; model: string; model_run_utc: string; issued_at: string; pipeline_version: string; status: string; inputs: Record<string, unknown> | null };
  inflow: { cwc_day: string; quantile_pct: number; value_cumecs: number | null }[];
  level: { cwc_day: string; quantile_pct: number; release_plan: string; level_m: number | null; storage_mcm: number | null; flags: string[] | null }[];
  rain: { cwc_day: string; subbasin: string; quantile_pct: number; value_mm: number | null }[];
  steps: RunStep[];
}
export interface Accuracy {
  n: number; rmse: number | null; mae: number | null; bias: number | null; pbias_pct: number | null; nse: number | null; kge: number | null;
}
export interface LeadAccuracy { lead_day: number; level: Accuracy; inflow_fin: Accuracy; inflow_derived: Accuracy }
export interface CalibrationScore {
  period: string; years: number[]; observation: string; observation_label: "measured" | "derived"; n: number; rmse_cumecs: number;
  mae_cumecs: number; kge: number; nse: number; nse_3day: number; r: number; pbias_pct: number;
}
export interface AccuracyData {
  by_lead: LeadAccuracy[];
  /** Forecast minus observed per weather run and lead day, newest first. */
  matrix: { run_day: string; inflow: (number | null)[]; against: ("measured" | "derived" | null)[]; level: (number | null)[] }[];
  calibration: { model: string; forcing: string; season: string; method: string; generated: string; scores: CalibrationScore[] };
}
export interface DataYear {
  year: number; days: number; missing_level: number; missing_storage: number; missing_outflow: number;
  missing_inflow_fin: number; missing_inflow_derived: number; flagged: number;
}
export interface DataDay {
  day: string; level_m: number | null; storage_mcm: number | null; outflow_cumecs: number | null; inflow_measured_cumecs: number | null;
  inflow_derived_cumecs: number | null; qc_flag: string | null; inflow_derived_flags: string[]; updated_at: string | null;
}
export interface DataQuality { years: DataYear[]; year: number | null; days: DataDay[] }
export interface RunStep {
  id: number; process: "ingest" | "forecast"; run_id: number | null; step: string; status: string; started_at: string;
  finished_at: string | null; detail: Record<string, unknown> | null; error: string | null;
}
export interface LogLine { at: string; source: string; level: "info" | "warn" | "error"; message: string; detail: string | null }
export interface ApiHour { hour: string; requests: number; errors: number; avg_ms: number | null }
export interface ApiStats {
  routes: { method: string; route: string; requests: number; refused: number; errors: number; avg_ms: number; max_ms: number; last_seen: string }[];
  hours: ApiHour[];
}
export interface HealthCheck { name: string; what: string; kind: "own" | "outside"; ok: boolean; status: number | null; ms: number; note: string | null }
export interface ParameterGroup { name: string; parameters: { name: string; value: string | number; unit: string; meaning: string; source: string }[] }
export interface DbInfo {
  size_bytes: number; version: string; started_at: string; schema_revision: string | null; connections: number; active: number;
  max_connections: number; cache_hit_pct: number | null; commits: number; rollbacks: number; deadlocks: number;
  longest_query_s: number | null; stats_since: string | null;
}
export interface SystemState {
  info: DbInfo | null; steps: RunStep[]; hours: ApiHour[]; activity: Database["activity"]; actions: { ingest: boolean; forecast: boolean };
}
export interface Database {
  info: DbInfo | null;
  tables: {
    table_name: string; total_bytes: number; rows_estimate: number | null; dead_rows: number | null; last_vacuum: string | null; last_write: string | null;
  }[];
  activity: {
    pid: number; kind: string; role_name: string | null; application: string | null; state: string | null; wait: string | null;
    query_start: string | null; seconds: number | null; query: string | null;
  }[];
}
export type Role = "system_admin" | "admin" | "official";
export interface Me { email: string; role: Role; name: string | null }
export interface Users {
  me: Me;
  users: { email: string; role: Role | "blocked"; name: string | null; invited_by: string; invited_at: string }[];
  audit: { id: number; actor: string; action: string; target: string | null; at: string }[];
}
export interface AdminMeta {
  generated_at: string; page?: number; has_more?: boolean; days?: number; first_day?: string | null; last_day?: string | null;
  pipeline_versions?: string[]; min_efficiency_n?: number; overdue_after_hours?: { ingest: number; forecast: number };
}
