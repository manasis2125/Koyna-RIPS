# Phase B — Database (Neon Postgres): design

| | |
|---|---|
| Date | 2026-12-06 |
| Status | draft, awaiting approval |
| Builds on | `packages/db` (pg pool, `db:check`), Neon project linked (Postgres 18.7, PostGIS 3.6.4 available, nothing created) |
| Feeds | Phase C (Neon Auth roles/RLS), Phase D (public + admin API), forecast pipeline writes |

## 1. Intent

One store for everything the platform publishes, with the project's rules enforced by the schema itself:
measured / derived / forecast never mixed, provenance on every row, missing data stays missing, and raw CWC data
lives here (private) instead of in the public repo.

## 2. Goals, non-goals, anti-goals

Goals
- Versioned migrations with **Alembic** executing raw SQL files, applied with the **direct** URL, tested first on a Neon branch.
- Separate schemas: `ref` (static/reference), `obs` (measured), `der` (derived), `fc` (forecast), `ops` (ingest
  runs, audit log). Neon Auth's own schema is managed by Neon (Phase C).
- Least-privilege roles: `rifs_ingest` (writes obs/der/fc), `rifs_api` (reads published views only), `rifs_admin`
  (ops + QC flags); owner role used only by migrations.
- Public reads go through **views** (`api.*`) that carry label + provenance columns, never through base tables.

Non-goals
- Auth tables and sessions (Phase C). Row-level security policies for admin users (Phase C; tables here are
  created with RLS enabled and only `ingest_rw` / `admin_rw` policies for the group roles, so they stay closed to every other role).
- Ensemble members in Postgres (see 5.4). Rasters/tiles (object storage).

Anti-goals
- Any `UPDATE` that overwrites a measured value. Corrections are new rows with a QC flag; history is kept.
- A forecast row without its run (issue time, model, version).
- Exceeding the free-plan storage (0.5 GB) by storing per-member hourly data.

## 3. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| A. Plain SQL migrations + ~80-line runner in `packages/db` (table `ops.schema_migrations`, checksum, one transaction per file) | Language-neutral; no new dependency; custom code. | Built first, **replaced 2026-12-06** by A2 at the user's request |
| **A2. Alembic revisions that execute raw SQL files** (`op.execute`), one transaction per revision, SHA-256 of each SQL file pinned in its revision, advisory lock in `env.py`, forward-only | Standard, well-known tool (user requirement); SQL stays the source of truth (PostGIS, RLS, grants); no SQLAlchemy models needed. | **Chosen** |
| B. Drizzle ORM schema + drizzle-kit | Typed TS queries, but Python writers would bypass it; PostGIS and views need raw SQL anyway. | Rejected for now |
| C. node-pg-migrate / dbmate | Mature, but another tool for ~10 files. | Fallback if the runner grows |

## 4. Schema

### `ref`
- `station(id text pk, name, source text, geom geography(Point,4326), elevation_m, meta jsonb)`
- `subbasin(code text pk, name, area_km2, geom geography(MultiPolygon,4326))` — the 19 units.
- `curve(id serial pk, kind text check in ('eac','spillway','outlet','powerhouse'), version text, params jsonb,
  source text, valid_from date, unique(kind, version))`
- `curve_point(curve_id fk, x double, y double, z double)` — EAC rows (level, capacity, area).

### `obs` (measured, append-only)
- `reading(station_id fk, code text check in ('HHS','FIN','FOL','STR','MPS'), obs_time timestamptz, value double
  null, unit text, qc_flag text default 'raw', source_ref text, ingested_at timestamptz default now(),
  primary key (station_id, code, obs_time, ingested_at))`
  - Latest value per key via view; earlier ingests kept. `value null` = reported missing.
- `generation(station text, day date, cumulative_mu double, source_ref, ingested_at, pk(station, day, ingested_at))` — CEA DGR6.

### `der` (derived)
- `inflow(day date, method_version text, inflow_cumecs double null, flags text[], inputs jsonb, computed_at,
  pk(day, method_version))`
- `powerhouse_draw(day, method_version, draw_mcm, pk(day, method_version))`

### `fc` (forecast)
- `run(id bigserial pk, model text, issued_at timestamptz, pipeline_version text, status text, created_at,
  unique(model, issued_at, pipeline_version))`
- `rain(run_id fk, subbasin text fk, valid_time timestamptz, quantile_pct smallint check in (10,50,90,-1), value_mm
  double, pk(run_id, subbasin, valid_time, quantile_pct))` — `-1` = deterministic.
- `inflow(run_id, valid_time, quantile_pct, value_cumecs, pk(...))`
- `level(run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan text, pk(...))`

### `ops`
- `alembic_version` (Alembic's version table, kept in `ops`)
- `ingest_run(id, source, started_at, finished_at, rows, status, error)`
- `audit(id, actor text, action text, target text, detail jsonb, at timestamptz)` — append-only (no UPDATE/DELETE grant).

### `api` (views, the only thing `rifs_api` can read)
- `api.reservoir_daily` — measured level/storage/outflow + derived inflow, each with `label`, `source`, `qc_flag`,
  `method_version`, `updated_at`.
- `api.forecast_latest` — latest successful run per model, quantiles, `label = 'forecast'`, disclaimer key.

## 5. Decisions inside the design

1. **Extensions:** `CREATE EXTENSION postgis` in migration 0001 (requires the user's go-ahead at apply time —
   AGENTS/skill rule).
2. **Time:** all `timestamptz` UTC; CWC day stored as `date` with documented 08:00 IST convention.
3. **Size budget:** quantiles only for forecasts ≈ 19 × 90 × 4 × 3 tables × 2 runs/day ≈ 41k rows/day,
   ~1.5 GB/yr → keep 30 days of full forecast rows plus daily verification summaries; older runs exported to
   object storage (Parquet). Ensemble members go straight to object storage.
4. **Branch workflow:** every migration applied to a Neon branch `mig-<version>` first, verified with
   `db:check` + a schema test, then to `production`.
5. **Grants:** `rifs_api` has `SELECT` on `api.*` only; no public role can reach base tables.

## 6. Verification
- Migration runner tests (checksum mismatch refuses, re-run is a no-op, failed file rolls back).
- Schema test on the branch: insert/select round trip per table, `rifs_api` denied on base tables,
  `UPDATE` on `obs.reading` denied for `rifs_ingest`, audit is append-only.
- Docs: `PROJECT_STRUCTURE.md` and `ARCHITECTURE.md` still name Supabase — updated to Neon in this phase.

## 7. Calls made by Claude (review these)
- SQL-first migrations instead of Drizzle.
- Quantiles in Postgres, members in object storage; 30-day retention of full forecast rows.
- Append-only measured data with re-ingest history.
