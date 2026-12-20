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
  role       text not null check (role in ('system_admin', 'admin', 'official', 'blocked')),
  name       text check (length(name) <= 80),
  invited_by text not null,
  invited_at timestamptz not null default now()
);

comment on table ops.admin_user is 'Who may open the admin area, by verified Google email. Signing in alone gives no access. Changed only through ops.admin_invite and ops.admin_remove; the first system admin is inserted by the operator. system_admin: everything. admin: starts runs, manages officials. official: reads only. blocked: no access.';

alter table ops.admin_user enable row level security;
revoke all on ops.admin_user from public;

-- The listed person making this request, whatever their role, or NULL. Owner rights, so it can read the list the
-- caller cannot.
create function ops.current_admin() returns text
language sql stable security definer set search_path = pg_catalog
as $$
  select u.email from ops.admin_user u
   where u.email = lower(btrim(nullif(current_setting('app.admin_email', true), ''))) and u.role <> 'blocked'
$$;

-- The same, only for people who run the system (system admin or admin).
create function ops.current_staff() returns text
language sql stable security definer set search_path = pg_catalog
as $$
  select u.email from ops.admin_user u where u.email = ops.current_admin() and u.role in ('system_admin', 'admin')
$$;
create function ops.is_system_admin() returns boolean
language sql stable security definer set search_path = pg_catalog
as $$
  select exists (select 1 from ops.admin_user u where u.email = ops.current_admin() and u.role = 'system_admin')
$$;

-- Addresses that open the admin area without an invitation, read only: the Central Water Commission, and the
-- Maharashtra Water Resources Department. All state departments share maharashtra.gov.in, so there the part before
-- the @ must end in "wrd" (the department's own style, e.g. name.punewrd@maharashtra.gov.in). nic.in is shared by
-- every ministry, so its officers need an invitation.
create function ops.is_official_email(p_email text) returns boolean
language sql immutable set search_path = pg_catalog
as $$
  select coalesce(p_email ~ '^[^@[:space:]]+@(cwc|wrd[.]maharashtra)[.]gov[.]in$'
               or p_email ~ '^[^@[:space:]]*wrd@maharashtra[.]gov[.]in$', false)
$$;

-- Read policies: rows only while the request belongs to a listed admin.
-- The list of people and the audit trail hold email addresses: not for officials.
create policy admin_api_read on ops.admin_user for select to rifs_admin_api using ((select ops.current_staff()) is not null);
create policy admin_api_read on ops.ingest_run for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on ops.audit for select to rifs_admin_api using ((select ops.current_staff()) is not null);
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

-- Opens the admin area for one request: who this is and with which role, or no row. The first visit of a water
-- department official puts them on the list, so that an admin can see who came in and can block them.
create function ops.admin_enter() returns table (email text, role text, name text)
language plpgsql security definer set search_path = pg_catalog
as $$
declare who text := lower(btrim(nullif(current_setting('app.admin_email', true), '')));
begin
  if ops.is_official_email(who) then
    insert into ops.admin_user as u (email, role, invited_by) values (who, 'official', 'official domain')
      on conflict do nothing;
    if found then insert into ops.audit (actor, action, target) values (who, 'official.first_visit', who); end if;
  end if;
  return query select u.email, u.role, u.name from ops.admin_user u where u.email = who and u.role <> 'blocked';
end $$;

-- Invite and remove run with owner rights so that every change also writes ops.audit in the same transaction.
-- A system admin manages everyone; an admin manages officials only; an official manages nobody.
-- SQLSTATEs: RA001 not an admin, RA002 cannot remove yourself, RA003 not on the list, RA004 needs a system admin,
-- 23505 already there, 23514 not an email address or not a role.
create function ops.admin_invite(p_email text, p_role text, p_name text) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  actor text := ops.current_staff();
  target text := lower(btrim(p_email));
begin
  if actor is null then raise exception 'not an admin' using errcode = 'RA001'; end if;
  if p_role = 'blocked' then raise exception 'not a role to invite' using errcode = '23514'; end if;
  if p_role <> 'official' and not ops.is_system_admin() then
    raise exception 'needs a system admin' using errcode = 'RA004';
  end if;
  -- Inviting a blocked person again lets them back in.
  delete from ops.admin_user u where u.email = target and u.role = 'blocked';
  insert into ops.admin_user (email, role, name, invited_by) values (target, p_role, nullif(btrim(p_name), ''), actor);
  insert into ops.audit (actor, action, target) values (actor, 'admin.invite.' || p_role, target);
end $$;

-- Nobody can remove themself, so one system admin always remains. The lock stops two admins removing each other at
-- the same moment: the second waits, then finds that it is no longer an admin. An official whose address opens the
-- area by itself is blocked instead of deleted; otherwise the next visit would put them back.
create function ops.admin_remove(p_email text) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  actor text;
  target text := lower(btrim(p_email));
  target_role text;
begin
  lock table ops.admin_user in share row exclusive mode;
  actor := ops.current_staff();
  if actor is null then raise exception 'not an admin' using errcode = 'RA001'; end if;
  if target = actor then raise exception 'cannot remove yourself' using errcode = 'RA002'; end if;
  select u.role into target_role from ops.admin_user u where u.email = target and u.role <> 'blocked';
  if not found then raise exception 'not on the list' using errcode = 'RA003'; end if;
  if target_role <> 'official' and not ops.is_system_admin() then
    raise exception 'needs a system admin' using errcode = 'RA004';
  end if;
  if ops.is_official_email(target) then
    update ops.admin_user u set role = 'blocked' where u.email = target;
  else
    delete from ops.admin_user u where u.email = target;
  end if;
  insert into ops.audit (actor, action, target) values (actor, 'admin.remove', target);
end $$;

-- Table health. Row counts are estimates (NULL = never analysed). Dead rows are cleaned up by autovacuum.
create function ops.admin_table_health()
returns table (table_name text, total_bytes bigint, rows_estimate bigint, dead_rows bigint, last_vacuum timestamptz)
language sql stable security definer set search_path = pg_catalog
as $$
  select n.nspname || '.' || c.relname, pg_total_relation_size(c.oid),
         case when c.reltuples < 0 then null else c.reltuples::bigint end,
         t.n_dead_tup, greatest(t.last_vacuum, t.last_autovacuum)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    left join pg_stat_all_tables t on t.relid = c.oid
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

-- Every process of this database and the server's own background processes (autovacuum, checkpointer, WAL writer).
-- A query that names a password or secret is never returned, and no client address is.
create function ops.admin_activity()
returns table (pid integer, kind text, role_name text, application text, state text, wait text,
               query_start timestamptz, seconds double precision, query text)
language sql volatile security definer set search_path = pg_catalog
as $$
  select a.pid, a.backend_type, a.usename::text, a.application_name, a.state, a.wait_event,
         a.query_start, extract(epoch from clock_timestamp() - a.query_start)::double precision,
         case when a.query ~* '(password|secret|token)' then '[hidden]' else left(a.query, 200) end
    from pg_stat_activity a
   where (a.datname = current_database() or a.datname is null) and a.pid <> pg_backend_pid()
     and ops.current_staff() is not null
   order by (a.backend_type = 'client backend') desc, a.query_start desc nulls last
   limit 60
$$;

-- Counters run since stats_since (Neon resets them when the compute restarts).
create function ops.admin_database_info()
returns table (size_bytes bigint, version text, started_at timestamptz, schema_revision text, connections integer,
               active integer, max_connections integer, cache_hit_pct double precision, commits bigint,
               rollbacks bigint, deadlocks bigint, longest_query_s double precision, stats_since timestamptz)
language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if ops.current_admin() is null then return; end if;
  return query
  select pg_database_size(current_database()), current_setting('server_version'), pg_postmaster_start_time(),
         (select v.version_num::text from ops.alembic_version v limit 1),
         (select count(*)::int from pg_stat_activity a where a.backend_type = 'client backend'),
         (select count(*)::int from pg_stat_activity a where a.backend_type = 'client backend' and a.state = 'active'),
         current_setting('max_connections')::int,
         100.0 * d.blks_hit / nullif(d.blks_hit + d.blks_read, 0)::double precision,
         d.xact_commit, d.xact_rollback, d.deadlocks,
         (select max(extract(epoch from clock_timestamp() - a.query_start))::double precision from pg_stat_activity a
           where a.state = 'active' and a.pid <> pg_backend_pid() and a.backend_type = 'client backend'),
         d.stats_reset
    from pg_stat_database d where d.datname = current_database();
end $$;

-- Steps inside a run (ingest, forecast), written while it works, so a run in progress can be watched.
create table ops.run_step (
  id          bigserial primary key,
  process     text not null check (process in ('ingest', 'forecast')),
  run_key     uuid not null,
  run_id      bigint,
  step        text not null check (length(step) <= 60),
  status      text not null default 'running' check (status in ('running', 'ok', 'failed')),
  started_at  timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  detail      jsonb,
  error       text check (length(error) <= 300)
);
create index run_step_recent on ops.run_step (process, started_at desc);
create index run_step_run on ops.run_step (process, run_id);
comment on table ops.run_step is 'What each run did, step by step. run_key is one attempt; run_id is ops.ingest_run.id or fc.run.id once known.';

-- API requests counted per minute, route and status. No address, person, query or header is kept.
create table ops.api_minute (
  minute   timestamptz not null,
  method   text not null,
  route    text not null,
  status   smallint not null,
  requests integer not null,
  total_ms double precision not null,
  max_ms   double precision not null,
  primary key (minute, method, route, status)
);

alter table ops.run_step enable row level security;
alter table ops.api_minute enable row level security;
revoke all on ops.run_step, ops.api_minute from public;
-- 0002 gave rifs_admin everything in ops that existed then; new tables stay closed except for admin reads.
create policy admin_api_read on ops.run_step for select to rifs_admin_api using ((select ops.current_admin()) is not null);
create policy admin_api_read on ops.api_minute for select to rifs_admin_api using ((select ops.current_admin()) is not null);
grant select on ops.run_step, ops.api_minute to rifs_admin_api;

create function ops.step_begin(p_process text, p_key uuid, p_run_id bigint, p_step text) returns bigint
language sql security definer set search_path = pg_catalog
as $$
  insert into ops.run_step (process, run_key, run_id, step) values (p_process, p_key, p_run_id, p_step) returning id
$$;
-- Closes a step only while it is running, so a finished step cannot be rewritten.
create function ops.step_end(p_id bigint, p_status text, p_detail jsonb, p_error text) returns void
language sql security definer set search_path = pg_catalog
as $$
  update ops.run_step set status = p_status, finished_at = clock_timestamp(), detail = p_detail, error = left(p_error, 300)
   where id = p_id and status = 'running'
$$;
create function ops.step_link(p_key uuid, p_run_id bigint) returns void
language sql security definer set search_path = pg_catalog
as $$
  update ops.run_step set run_id = p_run_id where run_key = p_key and run_id is null
$$;

-- Called by the Worker after each response. Needs no admin: public requests are counted too.
create function ops.record_api_request(p_method text, p_route text, p_status integer, p_ms double precision) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  insert into ops.api_minute as m values (date_trunc('minute', now()), left(p_method, 10), left(p_route, 120), p_status, 1, p_ms, p_ms)
  on conflict (minute, method, route, status) do update
    set requests = m.requests + 1, total_ms = m.total_ms + excluded.total_ms, max_ms = greatest(m.max_ms, excluded.max_ms);
  if random() < 0.002 then delete from ops.api_minute where minute < now() - interval '30 days'; end if;
end $$;

-- A run started from the admin area is written down with who started it.
create function ops.admin_log_action(p_action text, p_target text) returns void
language plpgsql security definer set search_path = pg_catalog
as $$
declare actor text := ops.current_staff();
begin
  if actor is null then raise exception 'not an admin' using errcode = 'RA001'; end if;
  insert into ops.audit (actor, action, target) values (actor, p_action, p_target);
end $$;

-- New functions are executable by everyone by default: close that, then open them for the admin API only.
revoke all on function ops.current_admin(), ops.current_staff(), ops.admin_enter(),
  ops.admin_invite(text, text, text), ops.admin_remove(text), ops.admin_table_health(),
  ops.admin_last_writes(), ops.admin_activity(), ops.admin_database_info() from public;
grant execute on function ops.current_admin(), ops.current_staff(), ops.admin_enter(),
  ops.admin_invite(text, text, text), ops.admin_remove(text), ops.admin_table_health(),
  ops.admin_last_writes(), ops.admin_activity(), ops.admin_database_info() to rifs_admin_api;

revoke all on function ops.is_system_admin(), ops.is_official_email(text) from public;

revoke all on function ops.step_begin(text, uuid, bigint, text), ops.step_end(bigint, text, jsonb, text),
  ops.step_link(uuid, bigint), ops.record_api_request(text, text, integer, double precision),
  ops.admin_log_action(text, text) from public;
grant usage on schema ops to rifs_forecast;
grant execute on function ops.step_begin(text, uuid, bigint, text), ops.step_end(bigint, text, jsonb, text),
  ops.step_link(uuid, bigint) to rifs_ingest, rifs_forecast;
grant execute on function ops.record_api_request(text, text, integer, double precision),
  ops.admin_log_action(text, text) to rifs_admin_api;
