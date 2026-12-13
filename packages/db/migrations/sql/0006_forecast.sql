-- 0006 forecast (slice 2A): run provenance, two release scenarios, lumped catchment seed, the forecast writer
-- role, the latest-forecast view rebuilt and a forecast-vs-measured skill view.
-- No login roles are created here (passwords are set by the operator, never in a migration).

-- fc.run provenance. model_run_utc is NOT NULL without a default: fc.* is empty everywhere when this runs, and
-- a non-empty fc.run makes the revision fail loudly instead of inventing a model run time.
-- state (model end state for the next run) and inputs (start HHS, FOL, CWC day, versions, flags) are internal:
-- no api.* view exposes them.
alter table fc.run add column model_run_utc timestamptz not null;
alter table fc.run add column state jsonb;
alter table fc.run add column inputs jsonb;
-- One row per model run and pipeline version: the same ECMWF run triggered twice cannot be written twice.
alter table fc.run add constraint run_model_model_run_utc_pipeline_version_key unique (model, model_run_utc, pipeline_version);

comment on column fc.run.model_run_utc is 'Initialisation time (UTC) of the NWP model run, read from the provider metadata.';
comment on column fc.run.state is 'Internal: model state checkpoint for the next run. Never exposed in api.*.';
comment on column fc.run.inputs is 'Internal: run inputs and flags (CWC day, start HHS, FOL, factor and parameter versions, error_tag; run flags as a text array under the key flags). Never exposed in api.* as a whole; api.forecast_latest shows only whitelisted entries of inputs->flags and the number inputs->fol_cumecs (the measured release held in current_release).';

-- fc.level: two release scenarios per valid_time; the plan joins the primary key.
alter table fc.level alter column release_plan set not null;
alter table fc.level add constraint level_release_plan_check check (release_plan in ('current_release', 'no_spill'));
alter table fc.level drop constraint level_pkey;
alter table fc.level add primary key (run_id, valid_time, quantile_pct, release_plan);

-- Per-row level flags (above_frl, off_curve, curve_extrapolated) set by the pipeline; NULL = none recorded.
alter table fc.level add column flags text[];

comment on column fc.level.release_plan is 'What-if scenarios, not predictions of operator action: current_release = fixed release at the last CWC FOL (FOU fallback); no_spill = release 0, an upper bound. All spillway gates closed, no lake evaporation in both.';
comment on column fc.level.flags is 'Per-row flags from routing: above_frl (kept, never capped), off_curve (level left the curve; values NULL), curve_extrapolated.';

-- The lumped catchment unit that lumped forecast rain refers to (the 19 sub-basins come later); idempotent.
insert into ref.subbasin (code, name, area_km2, geom)
values ('catchment', 'Koyna catchment above the dam (lumped)', 895.25, null)
on conflict (code) do nothing;

-- Forecast writer group role (NOLOGIN). The login role is created by the operator in SQL, in role rifs_forecast.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rifs_forecast') then
    create role rifs_forecast nologin;
  end if;
end $$;

-- Least privilege. fc.run: read (skip check, pipeline versions, last state, upsert RETURNING), insert, and update
-- only rows that are not ok yet (a failed or running row is re-used; an ok run is final). The runner's upsert
-- filters `where fc.run.status <> 'ok'` before this policy is checked, so a second run is still a clean skip.
-- Child tables: insert only (the runner never reads them back).
create policy forecast_read on fc.run for select to rifs_forecast using (true);
create policy forecast_insert on fc.run for insert to rifs_forecast with check (true);
create policy forecast_update_not_ok on fc.run for update to rifs_forecast using (status <> 'ok') with check (true);
create policy forecast_insert on fc.rain for insert to rifs_forecast with check (true);
create policy forecast_insert on fc.inflow for insert to rifs_forecast with check (true);
create policy forecast_insert on fc.level for insert to rifs_forecast with check (true);

-- Writes fc.* (no delete: a failed run stays as a 'failed' row), reads api.reservoir_daily, nothing else.
-- Foreign-key checks (fc.rain -> ref.subbasin, fc.* -> fc.run) run with the referenced table owner's rights,
-- so no grant on ref is needed.
grant usage on schema fc to rifs_forecast;
grant select, insert, update on fc.run to rifs_forecast;
grant insert on fc.rain, fc.inflow, fc.level to rifs_forecast;
grant usage on sequence fc.run_id_seq to rifs_forecast;
grant usage on schema api to rifs_forecast;
grant select on api.reservoir_daily to rifs_forecast;

-- CWC day of a valid_time: the IST date of (valid_time - 1 s), so a daily valid_time D 02:30 UTC (= D 08:00 IST,
-- the end of CWC day D) gives D. lead_day = cwc_day - UTC date of the model run - 1: the 00 UTC run of day R
-- issues after CWC day R closes, so lead 0 is CWC day R+1.
-- Both views are owner-rights (security_invoker stays false, as in 0003): rifs_api has no grant on fc.

drop view api.forecast_latest;

create view api.forecast_latest as
with latest_run as (
  -- a WHITELIST of inputs: the run flags in inputs->'flags' and the number inputs->'fol_cumecs'; nothing else of
  -- inputs or state leaves fc
  select distinct on (model) id, model, model_run_utc, issued_at, pipeline_version,
         case when jsonb_typeof(inputs -> 'fol_cumecs') = 'number'
              then (inputs ->> 'fol_cumecs')::double precision end as current_release_cumecs,
         array(select f
                 from jsonb_array_elements_text(case when jsonb_typeof(inputs -> 'flags') = 'array'
                                                     then inputs -> 'flags' else '[]'::jsonb end) as f
                where f in ('stale_start', 'start_lag', 'provisional_forcing', 'missing_release')
                order by f) as run_flags
    from fc.run
   where status = 'ok'
   order by model, model_run_utc desc, id desc
),
steps as (
  -- inflow and level rows are unioned, never joined, so the two level scenarios cannot multiply inflow rows
  select run_id, valid_time, quantile_pct, value_cumecs as inflow_cumecs, null::text as release_plan,
         null::double precision as level_m, null::double precision as storage_mcm, null::text[] as row_flags
    from fc.inflow
  union all
  select run_id, valid_time, quantile_pct, null::double precision, release_plan, level_m, storage_mcm, flags
    from fc.level
)
select r.model,
       r.model_run_utc,
       r.issued_at,
       r.pipeline_version,
       s.valid_time,
       ((s.valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date as cwc_day,
       ((s.valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date
         - (r.model_run_utc at time zone 'UTC')::date - 1 as lead_day,
       s.quantile_pct,
       s.inflow_cumecs,
       s.release_plan,
       s.level_m,
       s.storage_mcm,
       'forecast'::text as label,
       'not_official_warning'::text as disclaimer_key,
       r.run_flags || array(select f from unnest(coalesce(s.row_flags, '{}'::text[])) as f
                             where f in ('above_frl', 'off_curve', 'curve_extrapolated')) as flags,
       r.current_release_cumecs
  from latest_run r
  join steps s on s.run_id = r.id;

comment on view api.forecast_latest is 'Latest successful forecast run per model (newest model_run_utc): one row per (valid_time, quantile_pct, release_plan). Forecasts are not official warnings.';
comment on column api.forecast_latest.model_run_utc is 'Initialisation time (UTC) of the NWP model run behind this forecast.';
comment on column api.forecast_latest.cwc_day is 'CWC day the value belongs to: IST date of (valid_time - 1 s); a CWC day is 24 h ending 08:00 IST.';
comment on column api.forecast_latest.lead_day is 'cwc_day - UTC date of model_run_utc - 1; 0 = the first CWC day after the run.';
comment on column api.forecast_latest.quantile_pct is '10, 50, 90 or -1 = deterministic.';
comment on column api.forecast_latest.inflow_cumecs is 'forecast: reservoir inflow net of the western powerhouse draw, m3/s; NULL on level rows.';
comment on column api.forecast_latest.release_plan is 'Level rows only: current_release or no_spill; NULL on inflow rows.';
comment on column api.forecast_latest.level_m is 'forecast: routed reservoir level, m; may exceed FRL (kept, never clipped); NULL on inflow rows.';
comment on column api.forecast_latest.storage_mcm is 'forecast: routed storage, MCM; NULL on inflow rows.';
comment on column api.forecast_latest.label is 'Always forecast: model output, never measured or derived.';
comment on column api.forecast_latest.pipeline_version is 'Pipeline version of the forecast run (method version for provenance).';
comment on column api.forecast_latest.flags is 'Whitelisted flags: run-level (stale_start, start_lag, provisional_forcing, missing_release) on every row, plus per-row level flags (above_frl, off_curve, curve_extrapolated). Empty array = none.';
comment on column api.forecast_latest.current_release_cumecs is 'measured: the CWC release (FOL, FOU fallback via api.reservoir_daily.outflow_cumecs) of the issue day, m3/s, held constant in the current_release scenario; the same on every row of the run; NULL if CWC had none (then only no_spill is routed).';
comment on column api.forecast_latest.disclaimer_key is 'Front-end must show the not-an-official-warning disclaimer for this key.';

create view api.forecast_skill as
with ok_run as (
  select id, model, model_run_utc, pipeline_version
    from fc.run
   where status = 'ok'
),
inflow as (
  select run_id, valid_time, value_cumecs
    from fc.inflow
   where quantile_pct = -1
),
lvl as (
  select run_id, valid_time, level_m
    from fc.level
   where quantile_pct = -1 and release_plan = 'current_release'
),
steps as (
  -- each side has at most one row per (run_id, valid_time) after the filters, so the full join cannot multiply
  select coalesce(i.run_id, l.run_id) as run_id,
         coalesce(i.valid_time, l.valid_time) as valid_time,
         i.value_cumecs as inflow_fc,
         l.level_m as level_fc
    from inflow i
    full join lvl l on l.run_id = i.run_id and l.valid_time = i.valid_time
),
paired as (
  select r.id as run_id, r.model, r.model_run_utc, r.pipeline_version,
         ((s.valid_time - interval '1 second') at time zone 'Asia/Kolkata')::date as cwc_day,
         s.inflow_fc, s.level_fc
    from ok_run r
    join steps s on s.run_id = r.id
)
select p.run_id,
       p.model,
       p.model_run_utc,
       p.pipeline_version,
       p.cwc_day - (p.model_run_utc at time zone 'UTC')::date - 1 as lead_day,
       p.cwc_day,
       p.inflow_fc,
       p.level_fc,
       d.level_m as level_hhs,
       d.inflow_measured_cumecs as inflow_fin,
       d.inflow_derived_cumecs as inflow_derived,
       d.inflow_derived_flags as derived_flags,
       'forecast_vs_measured'::text as label
  from paired p
  join api.reservoir_daily d on d.day = p.cwc_day;

comment on view api.forecast_skill is 'Every ok forecast run paired with the CWC day it forecast, where api.reservoir_daily has that day: deterministic inflow and current_release level beside CWC HHS, CWC FIN and derived inflow.';
comment on column api.forecast_skill.lead_day is 'cwc_day - UTC date of model_run_utc - 1; 0 = the first CWC day after the run.';
comment on column api.forecast_skill.cwc_day is 'CWC day: IST date of (valid_time - 1 s), joined to api.reservoir_daily.day.';
comment on column api.forecast_skill.inflow_fc is 'forecast: deterministic inflow (quantile -1), m3/s.';
comment on column api.forecast_skill.level_fc is 'forecast: level under the current_release scenario (quantile -1), m.';
comment on column api.forecast_skill.level_hhs is 'measured: CWC HHS, m (api.reservoir_daily.level_m).';
comment on column api.forecast_skill.inflow_fin is 'measured: CWC FIN, m3/s (api.reservoir_daily.inflow_measured_cumecs).';
comment on column api.forecast_skill.inflow_derived is 'derived: back-calculated inflow, m3/s (api.reservoir_daily.inflow_derived_cumecs); negative values kept.';
comment on column api.forecast_skill.derived_flags is 'Flags of the derived inflow, e.g. negative_inflow.';
comment on column api.forecast_skill.label is 'Always forecast_vs_measured: each column carries its own measured/derived/forecast label in its comment.';

grant select on api.forecast_latest, api.forecast_skill to rifs_api, rifs_admin;
