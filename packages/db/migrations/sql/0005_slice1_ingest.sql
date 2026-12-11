-- 0005 slice 1 (live reservoir): station seed, per-run counts, ingest status view, ingest read grant.
-- No login roles are created here (passwords are set by the operator, never in a migration).

-- The CWC FFS station every reading and derived row refers to; idempotent.
insert into ref.station (id, name, source)
values ('032-UKDPUNE', 'Koyna (Shivsagar) Dam', 'CWC FFS')
on conflict (id) do nothing;

-- Per-run counters (fetched/inserted/skipped per code). rifs_ingest already has select, insert, update
-- on ops.ingest_run (0002), which covers this column.
alter table ops.ingest_run add column counts jsonb;

comment on column ops.ingest_run.counts is 'Per-run counters written by the ingest (fetched, inserted, unchanged, skipped per code); NULL for runs that predate it.';

-- Ingest health for the public status line. Owner-rights view (security_invoker stays false, as in 0003):
-- rifs_api has no grant on ops or obs. One row per source that has ever run; no runs, no rows.
-- last_counts drops the per-day list the ingest stores (a full backfill touches thousands of days) and
-- days_touched gives its length instead.
-- newest_obs_time is independent of the runs. It drives the public freshness pill, so it must never claim
-- data the site does not have:
--   * only the codes the site shows (HHS, STR, FOL, FOU, FIN); MPS (dam rainfall) is not on the page;
--   * only the newest ingested version of each (code, obs_time), and only if that version has a value, so a
--     value CWC later blanked shows as missing instead of lingering (spec 7.4);
--   * never a reading time in the future (a CWC date typo would otherwise keep the pill green forever).
create view api.ingest_status as
with latest_run as (
  select distinct on (source) source, started_at, finished_at, status, counts
    from ops.ingest_run
   order by source, started_at desc, id desc
),
last_ok as (
  select source, max(finished_at) as last_ok_at
    from ops.ingest_run
   where status = 'ok'
   group by source
),
latest_version as (
  select distinct on (code, obs_time) code, obs_time, value
    from obs.reading
   where station_id = '032-UKDPUNE'
     and code in ('HHS', 'STR', 'FOL', 'FOU', 'FIN')
     and obs_time <= now()
   order by code, obs_time, ingested_at desc
),
newest as (
  select max(obs_time) as newest_obs_time
    from latest_version
   where value is not null
)
select r.source,
       r.started_at  as last_started_at,
       r.finished_at as last_finished_at,
       r.status      as last_status,
       o.last_ok_at,
       r.counts - 'days' as last_counts,
       case when jsonb_typeof(r.counts -> 'days') = 'array'
            then jsonb_array_length(r.counts -> 'days') end as days_touched,
       n.newest_obs_time,
       'measured'::text as label
  from latest_run r
  left join last_ok o on o.source = r.source
  cross join newest n;

comment on view api.ingest_status is 'Ingest health: latest run per source plus the newest current CWC reading time (shown codes, newest version with a value, not in the future).';
comment on column api.ingest_status.last_counts is 'Counters of the latest run (fetched, inserted, unchanged, skipped, derived) without the per-day list.';
comment on column api.ingest_status.days_touched is 'Number of IST days with inserted readings in the latest run; NULL when the run stored no day list.';
comment on column api.ingest_status.newest_obs_time is 'measured: newest obs_time for station 032-UKDPUNE over codes HHS, STR, FOL, FOU, FIN whose newest ingested version has a non-NULL value, excluding times after now(); independent of ingest runs.';
comment on column api.ingest_status.label is 'Always measured: timestamps describe CWC data and the ingest runs, not a model.';

grant select on api.ingest_status to rifs_api, rifs_admin;

-- The ingest role reads the public daily view to recompute derived inflow (it has no grant on the base tables it does not own).
grant usage on schema api to rifs_ingest;
grant select on api.reservoir_daily to rifs_ingest;
