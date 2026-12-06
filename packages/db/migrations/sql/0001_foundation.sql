-- 0001 foundation: PostGIS, schemas, group roles, reference tables.
-- Group roles are NOLOGIN; login users are created later and granted these roles.

create extension if not exists postgis;

create schema if not exists ref;
create schema if not exists obs;
create schema if not exists der;
create schema if not exists fc;
create schema if not exists ops;
create schema if not exists api;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rifs_ingest') then
    create role rifs_ingest nologin;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rifs_api') then
    create role rifs_api nologin;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rifs_admin') then
    create role rifs_admin nologin;
  end if;
end $$;

revoke all on schema ref, obs, der, fc, ops, api from public;

grant usage on schema ref, obs, der, fc, ops to rifs_ingest;
grant usage on schema ref, obs, der, fc, ops, api to rifs_admin;
grant usage on schema api to rifs_api;

-- ref: reference data (stations, sub-basins, versioned curves)
create table ref.station (
  id          text primary key,
  name        text not null,
  source      text not null,
  geom        geography(Point, 4326),
  elevation_m double precision,
  meta        jsonb
);

create table ref.subbasin (
  code     text primary key,
  name     text not null,
  area_km2 double precision,
  geom     geography(MultiPolygon, 4326)
);

create table ref.curve (
  id         serial primary key,
  kind       text not null check (kind in ('eac', 'spillway', 'outlet', 'powerhouse')),
  version    text not null,
  params     jsonb,
  source     text,
  valid_from date,
  unique (kind, version)
);

create table ref.curve_point (
  curve_id int not null references ref.curve on delete cascade,
  x        double precision not null,
  y        double precision not null,
  z        double precision,
  primary key (curve_id, x)
);

comment on column ref.curve_point.x is 'EAC curves: reservoir level (m); y = capacity (MCM); z = area.';

alter table ref.station enable row level security;
alter table ref.subbasin enable row level security;
alter table ref.curve enable row level security;
alter table ref.curve_point enable row level security;

create policy ingest_rw on ref.station for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ref.station for all to rifs_admin using (true) with check (true);
create policy ingest_rw on ref.subbasin for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ref.subbasin for all to rifs_admin using (true) with check (true);
create policy ingest_rw on ref.curve for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ref.curve for all to rifs_admin using (true) with check (true);
create policy ingest_rw on ref.curve_point for all to rifs_ingest using (true) with check (true);
create policy admin_rw on ref.curve_point for all to rifs_admin using (true) with check (true);

grant select, insert, update on all tables in schema ref to rifs_ingest;
grant all on all tables in schema ref to rifs_admin;
grant usage, select on all sequences in schema ref to rifs_ingest, rifs_admin;
