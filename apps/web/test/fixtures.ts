import type { ApiResult, DailyRow, Meta, StatusRow } from "../src/lib/api.js";

export const meta: Meta = {
  source: "CWC FFS 032-UKDPUNE",
  labels: {
    level_m: "measured", storage_mcm: "measured", outflow_cumecs: "measured",
    inflow_measured_cumecs: "measured", inflow_derived_cumecs: "derived",
  },
  method_version: "wb-1.0",
  generated_at: "2026-12-06T03:00:00.000Z",
  note: "Derived inflow is net of the western powerhouse draw (not in CWC FOL), like CWC FIN.",
};

export const rows: DailyRow[] = [
  {
    day: "2026-12-03", level_m: 657.41, storage_mcm: 2797.3, outflow_cumecs: 48.2, inflow_measured_cumecs: 21.5,
    inflow_derived_cumecs: 19.9, qc_flag: "FIN:raw,FOL:raw,HHS:raw,STR:raw", method_version: "wb-1.0",
    inflow_derived_flags: [], updated_at: "2026-12-04T03:20:00.000Z",
  },
  {
    day: "2026-12-04", level_m: null, storage_mcm: null, outflow_cumecs: 47.9, inflow_measured_cumecs: null,
    inflow_derived_cumecs: null, qc_flag: "FOL:raw", method_version: "wb-1.0",
    inflow_derived_flags: ["level_missing"], updated_at: "2026-12-05T03:20:00.000Z",
  },
  {
    day: "2026-12-05", level_m: 657.29, storage_mcm: 2788.6, outflow_cumecs: 52.4, inflow_measured_cumecs: 18.25,
    inflow_derived_cumecs: -7.3, qc_flag: "FIN:raw,FOL:raw,HHS:raw,STR:raw", method_version: "wb-1.0",
    inflow_derived_flags: ["negative_inflow"], updated_at: "2026-12-06T03:20:00.000Z",
  },
];

export const status: StatusRow[] = [
  {
    source: "cwc-ffs", last_started_at: "2026-12-06T02:50:00.000Z", last_finished_at: "2026-12-06T02:51:10.000Z",
    last_status: "ok", last_ok_at: "2026-12-06T02:51:10.000Z", last_counts: { inserted: 6 }, days_touched: 1,
    newest_obs_time: "2026-12-06T02:30:00.000Z", label: "measured",
  },
];

export const okDaily = { ok: true, data: rows, meta } as const satisfies ApiResult<DailyRow[]>;
export const okLatest = { ok: true, data: rows[2]! as DailyRow | null, meta } as const satisfies ApiResult<DailyRow | null>;
export const okStatus = { ok: true, data: status, meta: { ...meta, labels: { newest_obs_time: "measured" } } } as const satisfies ApiResult<StatusRow[]>;
export const down = { ok: false as const, error: "API unreachable" };
