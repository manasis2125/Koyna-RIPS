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

export const DB_INFO_SQL = `select size_bytes::float8 as size_bytes, version, started_at, schema_revision, connections, active,
       max_connections, cache_hit_pct, commits::float8 as commits, rollbacks::float8 as rollbacks,
       deadlocks::float8 as deadlocks, longest_query_s, stats_since
  from ops.admin_database_info()`;
export const DB_TABLES_SQL = `select h.table_name, h.total_bytes::float8 as total_bytes,
       h.rows_estimate::float8 as rows_estimate, h.dead_rows::float8 as dead_rows, h.last_vacuum, w.last_write
  from ops.admin_table_health() h left join ops.admin_last_writes() w using (table_name)
 order by h.total_bytes desc, h.table_name`;
export const DB_ACTIVITY_SQL = "select * from ops.admin_activity()";

export const USERS_SQL = `select email, role, name, invited_by, invited_at from ops.admin_user
  order by array_position(array['system_admin', 'admin', 'official', 'blocked'], role), invited_at, email`;
export const AUDIT_SQL = "select id::int as id, actor, action, target, at from ops.audit order by at desc, id desc limit 50";

const STEP = "s.id::int as id, s.process, s.run_id::int as run_id, s.step, s.status, s.started_at, s.finished_at, s.detail, s.error";
/** Steps of the newest attempt of each process. */
export const LATEST_STEPS_SQL = `with k as (
  select distinct on (process) process, run_key from ops.run_step order by process, started_at desc, id desc)
select ${STEP} from ops.run_step s join k using (process, run_key) order by s.process, s.id`;
export const RUN_STEPS_SQL = `select ${STEP} from ops.run_step s where s.process = $1 and s.run_id = $2 order by s.id`;

/** Every one of the last 24 hours, so an hour without requests shows as zero and not as a gap. */
export const API_HOURS_SQL = `select h as hour, coalesce(sum(m.requests), 0)::int as requests,
       coalesce(sum(m.requests) filter (where m.status >= 500), 0)::int as errors,
       (sum(m.total_ms) / nullif(sum(m.requests), 0))::float8 as avg_ms
  from generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') h
  left join ops.api_minute m on m.minute >= h and m.minute < h + interval '1 hour'
 group by h order by h`;
export const API_ROUTES_SQL = `select method, route, sum(requests)::int as requests,
       coalesce(sum(requests) filter (where status between 400 and 499), 0)::int as refused,
       coalesce(sum(requests) filter (where status >= 500), 0)::int as errors,
       (sum(total_ms) / sum(requests))::float8 as avg_ms, max(max_ms)::float8 as max_ms, max(minute) as last_seen
  from ops.api_minute where minute > now() - interval '24 hours'
 group by method, route order by requests desc, route, method`;

/** One timeline from everything the system writes down. */
export const LOG_SQL = `select * from (
  (select started_at as at, process as source, case when status = 'failed' then 'error' else 'info' end as level,
          step || ' ' || case status when 'running' then 'started' else status end as message,
          concat_ws(' ', error, case when finished_at is not null then
            round((extract(epoch from finished_at - started_at))::numeric, 1) || ' s' end, detail::text) as detail
     from ops.run_step order by started_at desc limit 200)
  union all
  (select coalesce(finished_at, started_at), 'ingest', case when status = 'failed' then 'error' else 'info' end,
          'Run ' || id || ' ' || status, concat_ws(' ', error, (counts - 'days')::text)
     from ops.ingest_run order by started_at desc limit 100)
  union all
  (select issued_at, 'forecast', case when status = 'failed' then 'error' else 'info' end,
          'Run ' || id || ' ' || status, concat_ws(' ', inputs ->> 'error_tag', pipeline_version)
     from fc.run order by issued_at desc limit 100)
  union all
  (select minute, 'api', case when status >= 500 then 'error' when status >= 400 then 'warn' else 'info' end,
          method || ' ' || route || ' ' || status,
          requests || ' in this minute, mean ' || round((total_ms / requests)::numeric) || ' ms'
     from ops.api_minute order by minute desc limit 200)
  union all
  (select at, 'admin', 'info', action || coalesce(' ' || target, ''), actor
     from ops.audit order by at desc limit 100)
) l where $1::text is null or l.source = $1 order by l.at desc limit 200`;

/** A second ingest at the same time would only repeat work; a dead one stops blocking after 10 minutes. */
export const INGEST_BUSY_SQL =
  "select exists (select 1 from ops.ingest_run where status = 'running' and started_at > now() - interval '10 minutes') as busy";
