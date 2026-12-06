-- 0002 data tables: measured (obs), derived (der), forecast (fc), operations (ops).
-- obs.* and ops.audit are append-only: no UPDATE/DELETE grant to any non-owner role.
-- Corrections are new rows (new ingested_at / qc_flag), never overwrites.

-- obs: measured (CWC FFS, CEA)
create table obs.reading (
  station_id  text not null references ref.station(id),
  code        text not null check (code in ('HHS', 'FIN', 'FOL', 'FOU', 'STR', 'MPS')),
  obs_time    timestamptz not null,
  value       double precision,
  unit        text,
  qc_flag     text not null default 'raw',
  source_ref  text,
  ingested_at timestamptz not null default now(),
  primary key (station_id, code, obs_time, ingested_at)
);

create index reading_code_time_idx on obs.reading (code, obs_time desc);

comment on table obs.reading is 'Measured CWC FFS readings, append-only; latest value per key via view, earlier ingests kept.';
comment on column obs.reading.code is 'CWC FFS code. FOU is CWC''s pre-2017 outflow code (FOL afterwards).';
comment on column obs.reading.value is 'NULL = reported missing; missing data stays missing, never interpolated.';
comment on column obs.reading.obs_time is 'UTC instant. For daily codes the CWC day is 24 h ending 08:00 IST (02:30 UTC).';
comment on column obs.reading.qc_flag is 'QC changes are new rows, never an UPDATE of an existing row.';

create table obs.generation (
  station       text not null,
  day           date not null,
  cumulative_mu double precision,
  source_ref    text,
  ingested_at   timestamptz not null default now(),
  primary key (station, day, ingested_at)
);

comment on table obs.generation is 'CEA daily hydro-reservoir report (Sub-Report-6): cumulative generation in MU, append-only.';
comment on column obs.generation.day is 'CWC day convention: 24 h ending 08:00 IST.';

-- der: derived (our water balance), recomputable
create table der.inflow (
  day           date not null,
  method_version text not null,
  inflow_cumecs double precision,
  flags         text[] not null default '{}',
  inputs        jsonb,
  computed_at   timestamptz not null default now(),
  primary key (day, method_version)
);

comment on table der.inflow is 'Derived (back-calculated) inflow. Negative inflow is flagged in flags, never hidden or clipped.';
comment on column der.inflow.day is 'CWC day convention: 24 h ending 08:00 IST.';

create table der.powerhouse_draw (
  day            date not null,
  method_version text not null,
  draw_mcm       double precision,
  computed_at    timestamptz not null default now(),
  primary key (day, method_version)
);

comment on table der.powerhouse_draw is 'Derived powerhouse draw (MCM) from CEA cumulative generation.';
comment on column der.powerhouse_draw.day is 'CWC day convention: 24 h ending 08:00 IST.';

-- fc: forecast (model output), recomputable
create table fc.run (
  id               bigserial primary key,
  model            text not null,
  issued_at        timestamptz not null,
  pipeline_version text not null,
  status           text not null check (status in ('running', 'ok', 'failed')),
  created_at       timestamptz not null default now(),
  unique (model, issued_at, pipeline_version)
);

create index run_model_issued_idx on fc.run (model, issued_at desc);

comment on table fc.run is 'One forecast run: no forecast row exists without its run (issue time, model, version).';

create table fc.rain (
  run_id       bigint not null references fc.run(id) on delete cascade,
  subbasin     text not null references ref.subbasin(code),
  valid_time   timestamptz not null,
  quantile_pct smallint not null check (quantile_pct in (10, 50, 90, -1)),
  value_mm     double precision,
  primary key (run_id, subbasin, valid_time, quantile_pct)
);

comment on column fc.rain.quantile_pct is '-1 = deterministic; otherwise percentile 10, 50 or 90.';

create table fc.inflow (
  run_id        bigint not null references fc.run(id) on delete cascade,
  valid_time    timestamptz not null,
  quantile_pct  smallint not null check (quantile_pct in (10, 50, 90, -1)),
  value_cumecs  double precision,
  primary key (run_id, valid_time, quantile_pct)
);

comment on column fc.inflow.quantile_pct is '-1 = deterministic; otherwise percentile 10, 50 or 90.';

create table fc.level (
  run_id       bigint not null references fc.run(id) on delete cascade,
  valid_time   timestamptz not null,
  quantile_pct smallint not null check (quantile_pct in (10, 50, 90, -1)),
  level_m      double precision,
  storage_mcm  double precision,
  release_plan text,
  primary key (run_id, valid_time, quantile_pct)
);

comment on column fc.level.quantile_pct is '-1 = deterministic; otherwise percentile 10, 50 or 90.';

-- ops: ingest runs and audit log
create table ops.ingest_run (
  id          bigserial primary key,
  source      text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  rows        integer,
  status      text not null check (status in ('running', 'ok', 'failed')),
  error       text
);

create table ops.audit (
  id     bigserial primary key,
  actor  text not null,
  action text not null,
  target text,
  detail jsonb,
  at     timestamptz not null default now()
);

comment on table ops.audit is 'Append-only audit log: no UPDATE/DELETE grant to any role.';

-- RLS: enabled on every table; one ingest_rw and one admin_rw policy each. Grants enforce append-only.
alter table obs.reading enable row level security;
alter table obs.generation enable row level security;
alter table der.inflow enable row level security;
alter table der.powerhouse_draw enable row level security;
alter table fc.run enable row level security;
alter table fc.rain enable row level security;
alter table fc.inflow enable row level security;
alter table fc.level enable row level security;
alter table ops.ingest_run enable row level security;
alter table ops.audit enable row level security;

create policy ingest_rw on obs.reading for all to rifs_ingest using (true) with check (true);
create policy admin_rw on obs.reading for all to rifs_admin using (true) with check (true);
create policy ingest_rw on obs.generation for all to rifs_ingest using (true) with check (true);
create policy admin_rw on obs.generation for all to rifs_admin using (true) with check (true);
create policy ingest_rw on der.inflow for all to rifs_ingest using (true) with check (true);
create policy admin_rw on der.inflow for all to rifs_admin using (true) with check (true);
create policy ingest_rw on der.powerhouse_draw for all to rifs_ingest using (true) with check (true);
create policy admin_rw on der.powerhouse_draw for all to rifs_admin using (true) with check (true);
create policy ingest_rw on fc.run for all to rifs_ingest using (true) with check (true);
create policy admin_rw on fc.run for all to rifs_admin using (true) with check (true);
create policy ingest_rw on fc.rain for all to rifs_ingest using (true) with check (true);
create policy admin_rw on fc.rain for all to rifs_admin using (true) with check (true);
create policy ingest_rw on fc.inflow for all to rifs_ingest using (true) with check (true);
create policy admin_rw on fc.inflow for all to rifs_admin using (true) with check (true);
create policy ingest_rw on fc.level for all to rifs_ingest using (true) with check (true);
create policy admin_rw on fc.level for all to rifs_admin using (true) with check (true);
create policy ingest_rw on ops.ingest_run for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ops.ingest_run for all to rifs_admin using (true) with check (true);
create policy ingest_rw on ops.audit for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ops.audit for all to rifs_admin using (true) with check (true);

-- Grants (0001 sets no default privileges, so every table and sequence is granted explicitly)
revoke all on all tables in schema obs, der, fc, ops from public;
revoke all on all sequences in schema fc, ops from public;

-- rifs_ingest: append-only on obs and ops.audit; may close its own ingest_run; recomputable der/fc
grant select, insert on all tables in schema obs to rifs_ingest;
grant select, insert on ops.audit to rifs_ingest;
grant select, insert, update on ops.ingest_run to rifs_ingest;
grant select, insert, update, delete on all tables in schema der to rifs_ingest;
grant select, insert, update, delete on all tables in schema fc to rifs_ingest;
grant usage, select on all sequences in schema fc, ops to rifs_ingest;

-- rifs_admin: read everything; insert audit rows only; QC changes are new obs rows, not updates
grant select on all tables in schema obs, der, fc, ops to rifs_admin;
grant insert on ops.audit to rifs_admin;
grant usage, select on sequence ops.audit_id_seq to rifs_admin;
