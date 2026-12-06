-- 0003 public API views: the only objects rifs_api may read.
-- Views stay security_invoker = false (the Postgres default, deliberately not set): rifs_api reads
-- them with the owner's rights and has NO grants on any base table, so a leaked rifs_api
-- credential cannot reach obs/der/fc/ops directly. RLS does not apply to the owner.
-- Measured, derived and forecast values are never mixed in one column; labels say which is which.

create view api.reservoir_daily as
with latest as (
  -- newest ingest per (station, code, obs_time); a NULL in the newest ingest stays NULL (missing stays missing)
  select distinct on (station_id, code, obs_time)
         station_id, code, obs_time, value, qc_flag, ingested_at
    from obs.reading
   where station_id = '032-UKDPUNE'
     and code in ('HHS', 'STR', 'FOL', 'FOU', 'FIN')
   order by station_id, code, obs_time, ingested_at desc
),
per_day as (
  -- one reading per (CWC day, code): the one closest to the nominal 08:00 IST, as packages/sources daily.ts does
  select distinct on (day, code)
         day, code, value, qc_flag, ingested_at
    from (
      select obs_time, (obs_time at time zone 'Asia/Kolkata')::date as day,
             abs(extract(epoch from (obs_time at time zone 'Asia/Kolkata')::time - time '08:00')) as dist,
             code, value, qc_flag, ingested_at
        from latest
    ) t
   order by day, code, dist, obs_time
),
measured as (
  select day,
         max(value) filter (where code = 'HHS') as level_m,
         max(value) filter (where code = 'STR') as storage_mcm,
         -- FOL has priority over FOU as in daily.ts: if the day has any FOL reading its value is used, even NULL (missing stays missing)
         case when count(*) filter (where code = 'FOL') > 0
              then max(value) filter (where code = 'FOL')
              else max(value) filter (where code = 'FOU') end as outflow_cumecs,
         max(value) filter (where code = 'FIN') as inflow_measured_cumecs,
         string_agg(code || ':' || qc_flag, ',' order by code) as qc_flag,
         max(ingested_at) as ingested_at
    from per_day
   group by day
),
derived as (
  select distinct on (day) day, inflow_cumecs, flags, method_version, computed_at
    from der.inflow
   order by day, computed_at desc, method_version
)
select coalesce(m.day, d.day) as day,
       m.level_m,
       m.storage_mcm,
       m.outflow_cumecs,
       m.inflow_measured_cumecs,
       d.inflow_cumecs as inflow_derived_cumecs,
       'measured'::text as label_level,
       'derived'::text as label_inflow_derived,
       'CWC FFS 032-UKDPUNE HHS/STR/FOL/FIN; derived inflow from der.inflow'::text as source,
       m.qc_flag,
       d.method_version,
       greatest(m.ingested_at, d.computed_at) as updated_at,
       d.flags as inflow_derived_flags
  from measured m
  full join derived d on d.day = m.day;

comment on view api.reservoir_daily is 'Public daily reservoir series: measured CWC values (latest ingest) beside the derived back-calculated inflow.';
comment on column api.reservoir_daily.day is 'CWC day, IST date of the reading (24 h ending 08:00 IST); the reading nearest 08:00 IST is used, as in packages/sources daily.ts.';
comment on column api.reservoir_daily.level_m is 'measured: CWC HHS, metres.';
comment on column api.reservoir_daily.storage_mcm is 'measured: CWC STR, MCM.';
comment on column api.reservoir_daily.outflow_cumecs is 'measured: CWC FOL, falling back to FOU (pre-2017 code) for the day, m3/s.';
comment on column api.reservoir_daily.inflow_measured_cumecs is 'measured: CWC FIN (dam-reported inflow), m3/s.';
comment on column api.reservoir_daily.inflow_derived_cumecs is 'derived: our water-balance inflow (der.inflow, latest computed_at); negative values are kept and carry their flag in inflow_derived_flags, never clipped.';
comment on column api.reservoir_daily.qc_flag is 'Provenance of the measured values as code:flag pairs, e.g. FIN:raw,HHS:raw.';
comment on column api.reservoir_daily.method_version is 'Method/curve version of the derived inflow.';
comment on column api.reservoir_daily.inflow_derived_flags is 'Flags of the derived inflow (der.inflow.flags), e.g. negative_inflow; flagged values are shown, never hidden or clipped.';
comment on column api.reservoir_daily.updated_at is 'Latest of the measured ingest time and the derived computed_at for the day.';

create view api.forecast_latest as
with latest_run as (
  select distinct on (model) id, model, issued_at, pipeline_version
    from fc.run
   where status = 'ok'
   order by model, issued_at desc, id desc
),
steps as (
  select run_id, valid_time, quantile_pct from fc.inflow
  union
  select run_id, valid_time, quantile_pct from fc.level
)
select r.model,
       r.issued_at,
       s.valid_time,
       s.quantile_pct,
       i.value_cumecs as inflow_cumecs,
       l.level_m,
       'forecast'::text as label,
       'not_official_warning'::text as disclaimer_key,
       r.pipeline_version
  from latest_run r
  join steps s on s.run_id = r.id
  left join fc.inflow i on i.run_id = s.run_id and i.valid_time = s.valid_time and i.quantile_pct = s.quantile_pct
  left join fc.level l on l.run_id = s.run_id and l.valid_time = s.valid_time and l.quantile_pct = s.quantile_pct;

comment on view api.forecast_latest is 'Latest successful forecast run per model. Forecasts are not official warnings.';
comment on column api.forecast_latest.quantile_pct is '10, 50, 90 or -1 = deterministic.';
comment on column api.forecast_latest.label is 'Always forecast: model output, never measured or derived.';
comment on column api.forecast_latest.pipeline_version is 'Pipeline version of the forecast run (method version for provenance).';
comment on column api.forecast_latest.disclaimer_key is 'Front-end must show the not-an-official-warning disclaimer for this key.';

grant select on all tables in schema api to rifs_api, rifs_admin;
