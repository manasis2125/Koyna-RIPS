-- 0004: finite-value checks on every numeric value column; drop the legacy runner table.
--
-- Why finite checks: a pandas/numpy writer turns a gap into NaN. Postgres stores NaN and +-Infinity in
-- double precision, and the public views would publish them as numbers. Missing data must stay NULL
-- (AGENTS rule 1), so NaN and +-Infinity are rejected here; NULL still passes (NOT IN yields NULL).
-- Added while every table is empty, so the checks validate instantly.
--
-- Why the drop: ops.schema_migrations is an empty table left by the SQL-first runner that Alembic
-- replaced (DECISIONS 2026-12-06). It has no RLS and no role grants; Alembic uses ops.alembic_version.

-- ref
alter table ref.station     add constraint station_elevation_m_finite check (elevation_m not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table ref.subbasin    add constraint subbasin_area_km2_finite   check (area_km2    not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table ref.curve_point add constraint curve_point_x_finite       check (x           not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table ref.curve_point add constraint curve_point_y_finite       check (y           not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table ref.curve_point add constraint curve_point_z_finite       check (z           not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));

-- obs (measured)
alter table obs.reading    add constraint reading_value_finite            check (value         not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table obs.generation add constraint generation_cumulative_mu_finite check (cumulative_mu not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));

-- der (derived)
alter table der.inflow          add constraint inflow_inflow_cumecs_finite     check (inflow_cumecs not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table der.powerhouse_draw add constraint powerhouse_draw_draw_mcm_finite check (draw_mcm      not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));

-- fc (forecast)
alter table fc.rain   add constraint rain_value_mm_finite       check (value_mm     not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table fc.inflow add constraint inflow_value_cumecs_finite check (value_cumecs not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table fc.level  add constraint level_level_m_finite       check (level_m      not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));
alter table fc.level  add constraint level_storage_mcm_finite   check (storage_mcm  not in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8));

-- legacy
drop table if exists ops.schema_migrations;
