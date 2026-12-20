/** SQL of the admin API. Runs as rifs_admin_api; every object read here checks ops.current_admin() in the database. */

/** CWC ingest runs every hour, the forecast once a day; later than this after the last good run is overdue. */
export const OVERDUE_AFTER_HOURS = { ingest: 3, forecast: 30 } as const;
/** A run still `running` after an hour has died: ingest takes minutes and the forecast job is cut at 10 minutes. */
export const STUCK_AFTER = "1 hour";

/**
 * Both kinds of run in one shape. The ingest's per-day list is replaced by its length. A forecast run row is written
 * when the run ends, so it has an end time only; its start is not recorded.
 */
const RUNS = `select 'ingest' as kind, id::int as id, source as name, started_at, finished_at,
         coalesce(finished_at, started_at) as at, status, error, counts - 'days' as counts,
         null::text as version, null::timestamptz as model_run_utc, null::jsonb as flags
    from ops.ingest_run
  union all
  select 'forecast', id::int, model, null, issued_at, issued_at, status, inputs ->> 'error_tag', null,
         pipeline_version, model_run_utc, inputs -> 'flags'
    from fc.run`;

export const RUNS_SQL = `select r.*, (r.status = 'running' and r.at < now() - interval '${STUCK_AFTER}') as stuck
  from (${RUNS}) r
 where ($1::text is null or r.kind = $1) and ($2::text is null or r.status = $2)
 order by r.at desc, r.kind, r.id desc
 limit $3 offset $4`;

export const CYCLES_SQL = `with r as (${RUNS}),
latest as (select distinct on (kind, name) * from r order by kind, name, at desc, id desc)
select l.kind, l.name, l.at as last_at, l.status as last_status, l.error as last_error,
       (l.status = 'running' and l.at < now() - interval '${STUCK_AFTER}') as stuck,
       (select max(x.at) from r x where x.kind = l.kind and x.name = l.name and x.status = 'ok') as last_ok_at,
       (select count(*)::int from r x where x.kind = l.kind and x.name = l.name and x.at > now() - interval '7 days') as runs_7d,
       (select count(*)::int from r x where x.kind = l.kind and x.name = l.name and x.at > now() - interval '7 days'
           and x.status = 'failed') as failed_7d
  from latest l
 order by l.kind desc, l.name`;

export const RUN_SQL = `select id::int as id, model, model_run_utc, issued_at, pipeline_version, status, inputs
  from fc.run where id = $1`;

const CWC_DAY = "((valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date::text as cwc_day";
export const RUN_INFLOW_SQL = `select ${CWC_DAY}, quantile_pct, value_cumecs from fc.inflow
 where run_id = $1 order by valid_time, quantile_pct`;
export const RUN_LEVEL_SQL = `select ${CWC_DAY}, quantile_pct, release_plan, level_m, storage_mcm, flags from fc.level
 where run_id = $1 order by valid_time, release_plan, quantile_pct`;
export const RUN_RAIN_SQL = `select ${CWC_DAY}, subbasin, quantile_pct, value_mm from fc.rain
 where run_id = $1 order by valid_time, subbasin, quantile_pct`;

// One row per (model run, CWC day): a forced re-run must not count a day twice, so the newest run wins.
export const ACCURACY_SQL = `select distinct on (model, model_run_utc, cwc_day)
       model, lead_day, cwc_day::text as cwc_day, pipeline_version, inflow_fc, level_fc, level_hhs, inflow_fin,
       inflow_derived, derived_flags
  from ops.admin_forecast_skill
 where model = $1 and lead_day between 0 and 3
   and cwc_day > (now() at time zone 'Asia/Kolkata')::date - $2::int
 order by model, model_run_utc, cwc_day, run_id desc`;

/** Every calendar day from the first stored day to yesterday (IST); a day without a row is a missing day. */
const CALENDAR = `with d as materialized (
  select day, level_m, storage_mcm, outflow_cumecs, inflow_measured_cumecs, inflow_derived_cumecs, qc_flag,
         inflow_derived_flags, updated_at
    from api.reservoir_daily
   where day < (now() at time zone 'Asia/Kolkata')::date
),
cal as (
  select g::date as day
    from (select min(day) as first from d) f,
         generate_series(f.first::timestamp, (now() at time zone 'Asia/Kolkata')::date - interval '1 day', interval '1 day') g
)`;
const FLAGGED = `(d.qc_flag ~ ':(?!raw(,|$))' or cardinality(d.inflow_derived_flags) > 0)`;
const MISSING = `(d.level_m is null or d.storage_mcm is null or d.outflow_cumecs is null
   or d.inflow_measured_cumecs is null or d.inflow_derived_cumecs is null)`;

export const DATA_YEARS_SQL = `${CALENDAR}
select extract(year from cal.day)::int as year, count(*)::int as days,
       count(*) filter (where d.level_m is null)::int as missing_level,
       count(*) filter (where d.storage_mcm is null)::int as missing_storage,
       count(*) filter (where d.outflow_cumecs is null)::int as missing_outflow,
       count(*) filter (where d.inflow_measured_cumecs is null)::int as missing_inflow_fin,
       count(*) filter (where d.inflow_derived_cumecs is null)::int as missing_inflow_derived,
       count(*) filter (where ${FLAGGED})::int as flagged
  from cal left join d on d.day = cal.day
 group by 1 order by 1 desc`;

export const DATA_DAYS_SQL = `${CALENDAR}
select cal.day::text as day, d.level_m, d.storage_mcm, d.outflow_cumecs, d.inflow_measured_cumecs,
       d.inflow_derived_cumecs, d.qc_flag, coalesce(d.inflow_derived_flags, '{}') as inflow_derived_flags, d.updated_at
  from cal left join d on d.day = cal.day
 where extract(year from cal.day) = $1 and (${MISSING} or ${FLAGGED})
 order by cal.day desc`;

export const DB_INFO_SQL = `select size_bytes::float8 as size_bytes, version, started_at, schema_revision
  from ops.admin_database_info()`;
export const DB_TABLES_SQL = `select h.table_name, h.total_bytes::float8 as total_bytes,
       h.rows_estimate::float8 as rows_estimate, w.last_write
  from ops.admin_table_health() h left join ops.admin_last_writes() w using (table_name)
 order by h.total_bytes desc, h.table_name`;
export const DB_ACTIVITY_SQL = "select * from ops.admin_activity()";

export const USERS_SQL = "select email, invited_by, invited_at from ops.admin_user order by invited_at, email";
export const AUDIT_SQL = "select id::int as id, actor, action, target, at from ops.audit order by at desc, id desc limit 50";
