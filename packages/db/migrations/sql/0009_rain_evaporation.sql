-- 0009 public rain and evaporation: 19 sub-basins, lake evaporation, and the views behind them.
-- Forecast, derived and measured values stay in separate views; rifs_api reads views only.

-- The 19 model units (delineation v2); lumped 'catchment' stays for catchment means.
insert into ref.subbasin (code, name, area_km2, geom) values
  ('U-01', 'Navja', 62.47, null),
  ('U-02', 'Vajegaon', 50.15, null),
  ('U-03', 'Dicholi', 43.43, null),
  ('U-04', 'Gojegaon', 22.13, null),
  ('U-05', 'Aral', 16.83, null),
  ('U-06', 'Savarat', 94.01, null),
  ('U-07', 'Vankusawade', 29.53, null),
  ('U-08', 'Vasota', 82.28, null),
  ('U-09', 'Kas', 15.79, null),
  ('U-10', 'Khirkinde', 9.26, null),
  ('U-11', 'Kusapur', 48.19, null),
  ('U-12', 'Bamnoli', 29.5, null),
  ('U-13', 'Parvat', 39.29, null),
  ('U-14', 'Chakdev', 39.15, null),
  ('U-15', 'Solshi', 95.11, null),
  ('U-16', 'Tapola', 54.54, null),
  ('U-17', 'Makrandgad', 54.32, null),
  ('U-18', 'Mahabaleshwar', 59.28, null),
  ('U-19', 'Pratapgad', 50.0, null)
on conflict (code) do nothing;

-- derived: ECMWF IFS weather over the lake (Penman open water), times the lake area at that day's CWC level.
create table der.lake_evaporation (
  day            date not null,
  ew_mm          double precision not null check (ew_mm >= 0 and ew_mm < 'Infinity'::float8),
  lake_area_km2  double precision check (lake_area_km2 > 0 and lake_area_km2 < 'Infinity'::float8),
  volume_mcm     double precision check (volume_mcm >= 0 and volume_mcm < 'Infinity'::float8),
  method_version text not null,
  computed_at    timestamptz not null default now(),
  primary key (day, method_version)
);
comment on table der.lake_evaporation is 'Derived, not measured (no pan is public): Penman open-water evaporation from ECMWF IFS weather. No lake heat storage, so October to February is probably too low. Not used in the water balance.';
comment on column der.lake_evaporation.day is 'CWC day: 24 h ending 08:00 IST.';
comment on column der.lake_evaporation.lake_area_km2 is 'Lake area at the CWC level (HHS) of the day; NULL when CWC sent no level.';
comment on column der.lake_evaporation.volume_mcm is 'ew_mm x lake_area_km2 / 1000; NULL without a level.';

create table fc.lake_evaporation (
  run_id     bigint not null references fc.run(id) on delete cascade,
  valid_time timestamptz not null,
  ew_mm      double precision check (ew_mm >= 0 and ew_mm < 'Infinity'::float8),
  volume_mcm double precision check (volume_mcm >= 0 and volume_mcm < 'Infinity'::float8),
  primary key (run_id, valid_time)
);
comment on table fc.lake_evaporation is 'Forecast: same method as der.lake_evaporation, lake area held at the start level of the run.';

alter table der.lake_evaporation enable row level security;
alter table fc.lake_evaporation enable row level security;
create policy admin_rw on der.lake_evaporation for all to rifs_admin using (true) with check (true);
create policy admin_rw on fc.lake_evaporation for all to rifs_admin using (true) with check (true);
create policy forecast_rw on der.lake_evaporation for all to rifs_forecast using (true) with check (true);
create policy forecast_insert on fc.lake_evaporation for insert to rifs_forecast with check (true);
revoke all on der.lake_evaporation, fc.lake_evaporation from public;
grant select on der.lake_evaporation, fc.lake_evaporation to rifs_admin;
grant usage on schema der to rifs_forecast;
-- select: ON CONFLICT DO UPDATE reads the existing row
grant select, insert, update on der.lake_evaporation to rifs_forecast;
grant insert on fc.lake_evaporation to rifs_forecast;

-- Rain and lake evaporation of the newest ok run per model. Same run choice and day rules as api.forecast_latest.
create view api.forecast_rain_latest as
with latest_run as (
  select distinct on (model) id, model, model_run_utc, issued_at, pipeline_version
    from fc.run
   where status = 'ok'
   order by model, model_run_utc desc, id desc
),
steps as (
  select run_id, valid_time, subbasin, quantile_pct, value_mm as rain_mm, null::double precision as evaporation_mm,
         null::double precision as evaporation_mcm
    from fc.rain
  union all
  select run_id, valid_time, null, (-1)::smallint, null, ew_mm, volume_mcm
    from fc.lake_evaporation
)
select r.model,
       r.model_run_utc,
       r.issued_at,
       r.pipeline_version,
       ((s.valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date as cwc_day,
       ((s.valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date
         - (r.model_run_utc at time zone 'UTC')::date - 1 as lead_day,
       s.subbasin,
       s.quantile_pct,
       s.rain_mm,
       s.evaporation_mm,
       s.evaporation_mcm,
       'forecast'::text as label
  from latest_run r
  join steps s on s.run_id = r.id;
comment on view api.forecast_rain_latest is 'Forecast rain per sub-basin (and catchment mean) and forecast lake evaporation of the newest ok run per model. Rain rows have a subbasin, evaporation rows have none.';
comment on column api.forecast_rain_latest.rain_mm is 'forecast: bias-corrected rain, mm per CWC day.';
comment on column api.forecast_rain_latest.quantile_pct is '10, 50, 90 (ensemble model rows) or -1 = deterministic.';

-- measured: the rain gauge at the dam (CWC MPS, 24 h to 08:30 IST), newest ingest, reading nearest 08:30.
create view api.rain_daily as
with latest as (
  select distinct on (obs_time) obs_time, value, qc_flag, ingested_at
    from obs.reading
   where station_id = '032-UKDPUNE' and code = 'MPS'
   order by obs_time, ingested_at desc
)
select distinct on (day) day, value as rain_mm, qc_flag, 'measured'::text as label, ingested_at as updated_at
  from (select l.*, (obs_time at time zone 'Asia/Kolkata')::date as day,
               abs(extract(epoch from (obs_time at time zone 'Asia/Kolkata')::time - time '08:30')) as dist
          from latest l) t
 order by day, dist, obs_time;
comment on view api.rain_daily is 'measured: CWC MPS at the dam, mm in the 24 h to 08:30 IST on day. One gauge, not a catchment mean. NULL = CWC reported it missing.';

create view api.lake_evaporation_daily as
select distinct on (day) day, ew_mm, lake_area_km2, volume_mcm, method_version, computed_at, 'derived'::text as label
  from der.lake_evaporation
 order by day, computed_at desc, method_version;
comment on view api.lake_evaporation_daily is 'derived: lake evaporation per CWC day (der.lake_evaporation).';

comment on column api.forecast_latest.quantile_pct is '-1 = deterministic; 10, 50, 90 = ensemble percentiles (rows of the ensemble model).';

grant select on api.forecast_rain_latest, api.rain_daily, api.lake_evaporation_daily to rifs_api, rifs_admin;
