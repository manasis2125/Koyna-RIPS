-- PENDING revision: admin access (Slice 3, part 1). Not numbered yet, see README.md in this folder.
-- The invite-only admin list, a least-privilege role for the admin API, and row-level security that reads the list.
-- No login role is created here (passwords are set by the operator, never in a migration).
--
-- How a request is authorised: the Worker verifies the user's Neon Auth token, opens a transaction, and sets
-- app.admin_email to the verified email. Every policy, view and function below asks ops.current_admin(), so a
-- route that forgot its own check still gets no rows. This does not protect against a leaked database password:
-- whoever holds it can set app.admin_email. Keep that login in Hyperdrive only.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rifs_admin_api') then
    create role rifs_admin_api nologin;
  end if;
end $$;

create table ops.admin_user (
  email      text primary key check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
  invited_by text not null,
  invited_at timestamptz not null default now()
);

comment on table ops.admin_user is 'Who may open the admin area, by verified Google email. Signing in alone gives no access. Changed only through ops.admin_invite and ops.admin_remove; the first admin is inserted by the operator.';

alter table ops.admin_user enable row level security;
revoke all on ops.admin_user from public;

-- The admin making this request, or NULL. Owner rights, so it can read the list the caller cannot.
create function ops.current_admin() returns text
language sql stable security definer set search_path = pg_catalog
as $$
  select u.email from ops.admin_user u
   where u.email = lower(btrim(nullif(current_setting('app.admin_email', true), '')))
$$;

-- Read policies: rows only while the request belongs to a listed admin.
create policy admin_api_read on ops.admin_user for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on ops.ingest_run for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on ops.audit for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on fc.run for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on fc.rain for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on fc.inflow for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on fc.level for select to rifs_admin_api using ((select ops.current_admin()) is not null);

grant usage on schema ops, fc, api to rifs_admin_api;
grant select on ops.admin_user, ops.ingest_run, ops.audit to rifs_admin_api;
-- fc.run.state (the model checkpoint) is left out on purpose.
grant select (id, model, issued_at, pipeline_version, status, created_at, model_run_utc, inputs) on fc.run to rifs_admin_api;
grant select on fc.rain, fc.inflow, fc.level to rifs_admin_api;
grant select on api.reservoir_daily to rifs_admin_api;

-- api.forecast_skill is an owner-rights view, so base-table policies do not apply to it: gate it here.
create view ops.admin_forecast_skill as
select s.* from api.forecast_skill s where (select ops.current_admin()) is not null;
comment on view ops.admin_forecast_skill is 'api.forecast_skill for a listed admin; no rows for anyone else.';
grant select on ops.admin_forecast_skill to rifs_admin_api;

-- Invite and remove run with owner rights so that every change also writes ops.audit in the same transaction.
-- SQLSTATEs: RA001 not an admin, RA002 cannot remove yourself, RA003 not on the list, 23505 already there,
-- 23514 not an email address.
create function ops.admin_invite(p_email text) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  actor text := ops.current_admin();
  target text := lower(btrim(p_email));
begin
  if actor is null then raise exception 'not an admin' using errcode = 'RA001'; end if;
  insert into ops.admin_user (email, invited_by) values (target, actor);
  insert into ops.audit (actor, action, target) values (actor, 'admin.invite', target);
end $$;

-- Nobody can remove themself, so one admin always remains. The lock stops two admins removing each other at
-- the same moment: the second waits, then finds that it is no longer an admin.
create function ops.admin_remove(p_email text) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  actor text;
  target text := lower(btrim(p_email));
begin
  lock table ops.admin_user in share row exclusive mode;
  actor := ops.current_admin();
  if actor is null then raise exception 'not an admin' using errcode = 'RA001'; end if;
  if target = actor then raise exception 'cannot remove yourself' using errcode = 'RA002'; end if;
  delete from ops.admin_user where email = target;
  if not found then raise exception 'not on the list' using errcode = 'RA003'; end if;
  insert into ops.audit (actor, action, target) values (actor, 'admin.remove', target);
end $$;

-- Table health. Row counts are the planner's estimate (NULL = never analysed), not an exact count.
create function ops.admin_table_health()
returns table (table_name text, total_bytes bigint, rows_estimate bigint)
language sql stable security definer set search_path = pg_catalog
as $$
  select n.nspname || '.' || c.relname, pg_total_relation_size(c.oid),
         case when c.reltuples < 0 then null else c.reltuples::bigint end
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r' and n.nspname in ('ref', 'obs', 'der', 'fc', 'ops')
     and ops.current_admin() is not null
   order by 1
$$;

-- Newest write per data table, so a table that stopped filling is visible.
create function ops.admin_last_writes()
returns table (table_name text, last_write timestamptz)
language sql stable security definer set search_path = pg_catalog
as $$
  select t.table_name, t.last_write from (
    select 'obs.reading' as table_name, (select max(ingested_at) from obs.reading) as last_write
    union all select 'obs.generation', (select max(ingested_at) from obs.generation)
    union all select 'der.inflow', (select max(computed_at) from der.inflow)
    union all select 'fc.run', (select max(issued_at) from fc.run)
    union all select 'ops.ingest_run', (select max(started_at) from ops.ingest_run)
    union all select 'ops.audit', (select max(at) from ops.audit)
  ) t where ops.current_admin() is not null
$$;

-- Connections to this database. A query that names a password or secret is never returned, and no client address is.
create function ops.admin_activity()
returns table (pid integer, role_name text, application text, state text, wait text,
               query_start timestamptz, seconds double precision, query text)
language sql volatile security definer set search_path = pg_catalog
as $$
  select a.pid, a.usename::text, a.application_name, a.state, a.wait_event,
         a.query_start, extract(epoch from clock_timestamp() - a.query_start)::double precision,
         case when a.query ~* '(password|secret|token)' then '[hidden]' else left(a.query, 200) end
    from pg_stat_activity a
   where a.datname = current_database() and a.pid <> pg_backend_pid() and a.backend_type = 'client backend'
     and ops.current_admin() is not null
   order by a.query_start desc nulls last
   limit 50
$$;

create function ops.admin_database_info()
returns table (size_bytes bigint, version text, started_at timestamptz, schema_revision text)
language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if ops.current_admin() is null then return; end if;
  return query select pg_database_size(current_database()), current_setting('server_version'),
                      pg_postmaster_start_time(), (select v.version_num::text from ops.alembic_version v limit 1);
end $$;

-- New functions are executable by everyone by default: close that, then open them for the admin API only.
revoke all on function ops.current_admin(), ops.admin_invite(text), ops.admin_remove(text), ops.admin_table_health(),
  ops.admin_last_writes(), ops.admin_activity(), ops.admin_database_info() from public;
grant execute on function ops.current_admin(), ops.admin_invite(text), ops.admin_remove(text), ops.admin_table_health(),
  ops.admin_last_writes(), ops.admin_activity(), ops.admin_database_info() to rifs_admin_api;
