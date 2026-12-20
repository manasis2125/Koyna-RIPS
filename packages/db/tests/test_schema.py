"""Live-DB schema tests on a Neon test branch. Run: python packages/db/tests/test_schema.py

Needs TEST_DATABASE_URL (direct URL of a throwaway branch); every test skips without it.
Each data test runs in one transaction that is rolled back. The URL is never printed.
"""
import argparse
import contextlib
import datetime as dt
import hashlib
import os
import shutil
import sys
import tempfile
from pathlib import Path

DB = Path(__file__).resolve().parents[1]
MIGRATIONS = DB / "migrations"
ENV_VAR = "TEST_DATABASE_URL"


class Skip(Exception):
    pass


def _url() -> str:
    url = os.environ.get(ENV_VAR)
    if not url:
        raise Skip(f"{ENV_VAR} is not set (needs a Neon test branch direct URL)")
    return url


def _config(script_dir: Path = MIGRATIONS):
    """Alembic Config for in-process runs; `-x test=1` makes env.py read TEST_DATABASE_URL."""
    from alembic.config import Config

    cfg = Config(str(DB / "alembic.ini"))
    cfg.set_main_option("script_location", str(script_dir))
    cfg.cmd_opts = argparse.Namespace(x=["test=1"])
    return cfg


def _upgrade(script_dir: Path = MIGRATIONS) -> None:
    from alembic import command

    cached = sys.modules.pop("sqlfile", None)  # sqlfile.SQL_DIR is fixed at import: reload per script dir
    try:
        command.upgrade(_config(script_dir), "head")
    finally:
        sys.modules.pop("sqlfile", None)
        if cached is not None:
            sys.modules["sqlfile"] = cached


def _connect():
    import psycopg

    return psycopg.connect(_url())


def _version(conn) -> str:
    return conn.execute("select version_num from ops.alembic_version").fetchone()[0]


@contextlib.contextmanager
def _tx():
    """Connection inside a transaction that is always rolled back, with seed data and role membership."""
    _url()
    _upgrade()
    conn = _connect()
    try:
        # PG16+: the role creator has ADMIN but not SET on the group roles; rolled back with the tx.
        conn.execute("grant rifs_api, rifs_ingest, rifs_admin, rifs_forecast to current_user")
        conn.execute("insert into ref.station (id, name, source) values ('032-UKDPUNE', 'Koyna test', 'CWC') on conflict do nothing")
        conn.execute("insert into ref.subbasin (code, name) values ('T01', 'test basin') on conflict do nothing")
        yield conn
    finally:
        conn.rollback()
        conn.close()


def _expect(conn, sql: str, sqlstate: str, params=None) -> None:
    """Statement must fail with this SQLSTATE; a savepoint keeps the transaction usable."""
    import psycopg

    conn.execute("savepoint expect")
    try:
        conn.execute(sql, params)
    except psycopg.Error as e:
        assert e.sqlstate == sqlstate, f"expected {sqlstate}, got {e.sqlstate}: {sql}"
        conn.execute("rollback to savepoint expect")
        return
    raise AssertionError(f"expected SQLSTATE {sqlstate}, statement succeeded: {sql}")


def _reading(conn, code, ts, value, ingested_at, qc="raw"):
    conn.execute(
        "insert into obs.reading (station_id, code, obs_time, value, qc_flag, ingested_at) "
        "values ('032-UKDPUNE', %s, %s, %s, %s, %s)",
        (code, ts, value, qc, ingested_at),
    )


def _run(conn, model_run_utc, status="ok", model="zz-test-model", version="v1", issued_at=None, state=None, inputs=None):
    """Insert an fc.run row (model_run_utc is required since 0006) and return its id."""
    return conn.execute(
        "insert into fc.run (model, model_run_utc, issued_at, pipeline_version, status, state, inputs) "
        "values (%s, %s, coalesce(%s::timestamptz, now()), %s, %s, %s::jsonb, %s::jsonb) returning id",
        (model, model_run_utc, issued_at, version, status, state, inputs),
    ).fetchone()[0]


HEAD = "0009"  # latest revision; bump with each new revision

# Test days sit in 1960 (IST is +05:30 then) so they never collide with real data on the branch.
DAY = "1960-01-01"
T0 = "1960-01-01 02:30:00+00"  # 08:00 IST on DAY


def test_upgrade_applies_cleanly_and_rerun_is_noop():
    _url()
    _upgrade()
    _upgrade()
    with _connect() as conn:
        assert _version(conn) == HEAD


def test_rifs_api_reads_views_not_base_tables():
    with _tx() as conn:
        conn.execute("set local role rifs_api")
        _expect(conn, "select * from obs.reading", "42501")
        conn.execute("select * from api.reservoir_daily").fetchall()
        conn.execute("select * from api.forecast_latest").fetchall()


def test_rifs_ingest_is_append_only():
    with _tx() as conn:
        _reading(conn, "HHS", T0, 650.0, "1960-01-02 10:00+00")
        conn.execute("insert into ops.audit (actor, action) values ('t', 'x')")
        conn.execute("set local role rifs_ingest")
        _expect(conn, "update obs.reading set value = 1", "42501")
        _expect(conn, "delete from ops.audit", "42501")
        _reading(conn, "HHS", T0, 650.1, "1960-01-02 11:00+00")


def test_null_value_shows_null_not_zero():
    with _tx() as conn:
        _reading(conn, "HHS", T0, None, "1960-01-02 10:00+00")
        row = conn.execute("select level_m from api.reservoir_daily where day = '1960-01-01'").fetchone()
        assert row is not None and row[0] is None


def test_latest_ingest_wins_and_history_kept():
    with _tx() as conn:
        _reading(conn, "HHS", T0, 650.0, "1960-01-02 10:00+00")
        _reading(conn, "HHS", T0, 650.2, "1960-01-02 11:00+00")
        assert conn.execute("select level_m from api.reservoir_daily where day = '1960-01-01'").fetchone()[0] == 650.2
        assert conn.execute("select count(*) from obs.reading where station_id = '032-UKDPUNE' and code = 'HHS' and obs_time = %s", (T0,)).fetchone()[0] == 2


def test_view_columns_and_labels():
    with _tx() as conn:
        _reading(conn, "HHS", T0, 650.0, "1960-01-02 10:00+00")
        _reading(conn, "FIN", T0, 120.0, "1960-01-02 10:00+00")
        conn.execute("insert into der.inflow (day, method_version, inflow_cumecs) values ('1960-01-01', 'wb-1', -5)")
        r = conn.execute(
            "select level_m, inflow_measured_cumecs, inflow_derived_cumecs, label_level, label_inflow_derived, method_version "
            "from api.reservoir_daily where day = '1960-01-01'"
        ).fetchone()
        assert r == (650.0, 120.0, -5.0, "measured", "derived", "wb-1"), r


def test_fou_outflow_used_when_no_fol():
    with _tx() as conn:
        _reading(conn, "FOU", T0, 77.0, "1960-01-02 10:00+00")
        assert conn.execute("select outflow_cumecs from api.reservoir_daily where day = '1960-01-01'").fetchone()[0] == 77.0
        _reading(conn, "FOL", T0, 80.0, "1960-01-02 10:00+00")
        assert conn.execute("select outflow_cumecs from api.reservoir_daily where day = '1960-01-01'").fetchone()[0] == 80.0


def test_derived_flags_exposed():
    with _tx() as conn:
        conn.execute("insert into der.inflow (day, method_version, inflow_cumecs, flags) values ('1960-01-01', 'wb-1', -5, '{negative_inflow}')")
        r = conn.execute("select inflow_derived_cumecs, inflow_derived_flags from api.reservoir_daily where day = '1960-01-01'").fetchone()
        assert r == (-5.0, ["negative_inflow"]), r


def test_fol_null_does_not_fall_back_to_fou():
    with _tx() as conn:
        _reading(conn, "FOL", T0, None, "1960-01-02 10:00+00")
        _reading(conn, "FOU", T0, 77.0, "1960-01-02 10:00+00")
        assert conn.execute("select outflow_cumecs from api.reservoir_daily where day = '1960-01-01'").fetchone()[0] is None


def test_forecast_latest_uses_newest_ok_run():
    with _tx() as conn:
        old = _run(conn, "2026-07-01 00:00+00", issued_at="2026-07-01 06:00+00")
        new = _run(conn, "2026-07-02 00:00+00", status="failed", issued_at="2026-07-02 06:00+00")
        conn.execute("insert into fc.inflow values (%s, '2026-07-03 02:30+00', 50, 10.0)", (old,))
        conn.execute("insert into fc.inflow values (%s, '2026-07-03 02:30+00', 50, 99.0)", (new,))
        rows = conn.execute("select inflow_cumecs, label, disclaimer_key, pipeline_version, model_run_utc = '2026-07-01 00:00+00', "
                            "release_plan from api.forecast_latest where model = 'zz-test-model'").fetchall()
        assert rows == [(10.0, "forecast", "not_official_warning", "v1", True, None)], rows


def test_bad_quantile_is_check_violation():
    with _tx() as conn:
        run = _run(conn, "2026-07-01 00:00+00")
        _expect(conn, "insert into fc.rain values (%s, 'T01', now(), 25, 1.0)", "23514", (run,))


_APP_SCHEMAS = "('ref','obs','der','fc','ops')"


def test_every_base_table_has_rls():
    with _tx() as conn:
        rows = conn.execute(
            "select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
            f"where c.relkind in ('r','p') and n.nspname in {_APP_SCHEMAS} and not c.relrowsecurity "
            "and not (n.nspname = 'ops' and c.relname = 'alembic_version')"
        ).fetchall()
        assert not rows, f"tables without RLS: {rows}"


def test_rifs_api_has_no_base_table_access_and_selects_all_views():
    with _tx() as conn:
        privs = ("select", "insert", "update", "delete", "truncate", "references", "trigger")
        bad = []
        for (t,) in conn.execute(
            "select quote_ident(n.nspname) || '.' || quote_ident(c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace "
            f"where c.relkind in ('r','p','v','m','f') and n.nspname in {_APP_SCHEMAS}"
        ).fetchall():
            for p in privs:
                if conn.execute("select has_table_privilege('rifs_api', %s, %s)", (t, p)).fetchone()[0]:
                    bad.append((t, p))
        assert not bad, f"rifs_api has base-table privileges: {bad}"
        api_rels = conn.execute(
            "select quote_ident(n.nspname) || '.' || quote_ident(c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace "
            "where c.relkind in ('r','p','v','m','f') and n.nspname = 'api'"
        ).fetchall()
        assert api_rels, "api schema has no relations"
        for (t,) in api_rels:
            assert conn.execute("select has_table_privilege('rifs_api', %s, 'select')", (t,)).fetchone()[0], f"rifs_api cannot select {t}"


def test_no_role_can_update_or_delete_append_only_tables():
    with _tx() as conn:
        for role in ("rifs_ingest", "rifs_api", "rifs_admin", "public"):
            for t in ("obs.reading", "obs.generation", "ops.audit"):
                for p in ("update", "delete"):
                    assert not conn.execute("select has_table_privilege(%s, %s, %s)", (role, t, p)).fetchone()[0], f"{role} has {p} on {t}"


def test_group_roles_cannot_log_in():
    with _tx() as conn:
        rows = dict(conn.execute("select rolname, rolcanlogin from pg_roles where rolname in ('rifs_ingest','rifs_api','rifs_admin','rifs_forecast')").fetchall())
        assert set(rows) == {"rifs_ingest", "rifs_api", "rifs_admin", "rifs_forecast"}, rows
        assert not any(rows.values()), rows


def test_rifs_admin_privileges_match_design():
    with _tx() as conn:
        has = lambda t, p: conn.execute("select has_table_privilege('rifs_admin', %s, %s)", (t, p)).fetchone()[0]
        assert has("obs.reading", "select")
        assert has("ops.audit", "insert")
        assert not has("obs.reading", "update")
        conn.execute("set local role rifs_admin")
        conn.execute("select count(*) from obs.reading").fetchone()
        conn.execute("insert into ops.audit (actor, action) values ('t', 'x')")
        _expect(conn, "update obs.reading set value = 1", "42501")



def test_nan_and_infinity_rejected_null_allowed():
    with _tx() as conn:
        for bad in ("NaN", "Infinity", "-Infinity"):
            _expect(conn, "insert into obs.reading (station_id, code, obs_time, value) values ('032-UKDPUNE', 'HHS', %s, %s::float8)", "23514", (T0, bad))
        _reading(conn, "HHS", T0, None, "1960-01-02 00:00:00+00")
        run = _run(conn, "2026-07-01 00:00+00")
        _expect(conn, "insert into fc.rain values (%s, 'T01', now(), 50, 'NaN'::float8)", "23514", (run,))
        _expect(conn, "insert into der.inflow (day, method_version, inflow_cumecs) values (%s, 'zz-test', 'Infinity'::float8)", "23514", (DAY,))


def test_legacy_runner_table_dropped():
    with _tx() as conn:
        assert conn.execute("select to_regclass('ops.schema_migrations')").fetchone()[0] is None


def test_public_has_no_privilege_on_app_tables():
    with _tx() as conn:
        rows = conn.execute(
            "select table_schema||'.'||table_name, privilege_type from information_schema.role_table_grants "
            f"where grantee = 'PUBLIC' and table_schema in {_APP_SCHEMAS} or (grantee = 'PUBLIC' and table_schema = 'api')"
        ).fetchall()
        assert not rows, f"PUBLIC grants: {rows}"
        # sanity: the catalog query sees grants at all (rifs_api has SELECT on api views)
        seen = conn.execute("select count(*) from information_schema.role_table_grants where grantee = 'rifs_api' and table_schema = 'api'").fetchone()[0]
        assert seen >= 2, "catalog query returned nothing; check is vacuous"


def test_failing_revision_leaves_nothing():
    _url()
    _upgrade()
    with tempfile.TemporaryDirectory() as d:
        script_dir = Path(d) / "migrations"
        shutil.copytree(MIGRATIONS, script_dir, ignore=shutil.ignore_patterns("__pycache__"))
        sql = "create table ops.zz_failing_rev (a int);\nselect 1/0;\n"
        (script_dir / "sql" / "0099_fail.sql").write_text(sql, encoding="utf-8")
        pin = hashlib.sha256(sql.encode("utf-8")).hexdigest()
        (script_dir / "versions" / "0099_fail.py").write_text(
            'import sqlfile\nrevision = "0099"\ndown_revision = "' + HEAD + '"\nbranch_labels = None\ndepends_on = None\n\n'
            f'def upgrade():\n    sqlfile.run("0099_fail.sql", "{pin}")\n\n'
            'def downgrade():\n    raise NotImplementedError\n',
            encoding="utf-8",
        )
        try:
            _upgrade(script_dir)
        except Exception as e:  # must be the division error from select 1/0, not a harness failure
            chain, cur = [], e
            while cur is not None and cur not in chain:
                chain.append(cur)
                cur = cur.__cause__ or cur.__context__ or getattr(cur, "orig", None)
            assert any(getattr(c, "sqlstate", None) == "22012" or "division by zero" in str(c) for c in chain),                 f"unexpected failure (not division by zero): {type(e).__name__}"
        else:
            raise AssertionError("the failing revision must raise")
    with _connect() as conn:
        assert _version(conn) == HEAD
        assert conn.execute("select to_regclass('ops.zz_failing_rev')").fetchone()[0] is None


def test_station_seeded():
    _url()
    _upgrade()
    with _connect() as conn:
        row = conn.execute("select name, source from ref.station where id = '032-UKDPUNE'").fetchone()
        assert row == ("Koyna (Shivsagar) Dam", "CWC FFS")


def test_ingest_run_has_counts():
    with _tx() as conn:
        row = conn.execute("select data_type, is_nullable from information_schema.columns "
                           "where table_schema = 'ops' and table_name = 'ingest_run' and column_name = 'counts'").fetchone()
        assert row == ("jsonb", "YES")


def test_ingest_status_reports_newest_value_time():
    with _tx() as conn:
        # Times sit just before now() (transaction start) so they are the newest readings on the branch.
        now = conn.execute("select now()").fetchone()[0]
        sec = dt.timedelta(seconds=1)
        _reading(conn, "HHS", now - 4 * sec, 600.0, now - 2 * dt.timedelta(hours=1))   # counts
        # retracted: CWC blanked it later, so the newest version is NULL and the older value must not count
        _reading(conn, "HHS", now - 3 * sec, 601.0, now - 2 * dt.timedelta(hours=1))
        _reading(conn, "HHS", now - 3 * sec, None, now - dt.timedelta(hours=1))
        _reading(conn, "MPS", now - 2 * sec, 12.0, now - dt.timedelta(hours=1))        # code not shown on the site
        _reading(conn, "STR", now + dt.timedelta(days=1), 2000.0, now - dt.timedelta(hours=1))  # future-dated typo
        conn.execute("insert into ops.ingest_run (source, status, counts) values ('cwc-ffs-test', 'ok', "
                     "'{\"inserted\": 2, \"days\": [\"2026-12-01\", \"2026-12-02\"]}')")
        row = conn.execute("select newest_obs_time = %s, label, last_status, last_counts, days_touched "
                           "from api.ingest_status where source = 'cwc-ffs-test'", (now - 4 * sec,)).fetchone()
        assert row[0] is True, "newest_obs_time must skip retracted, MPS and future readings"
        assert row[1] == "measured" and row[2] == "ok"
        assert row[3] == {"inserted": 2} and row[4] == 2


def test_rifs_ingest_reads_reservoir_daily():
    with _tx() as conn:
        conn.execute("set local role rifs_ingest")
        conn.execute("select * from api.reservoir_daily limit 1").fetchall()


def test_rifs_api_reads_ingest_status():
    with _tx() as conn:
        conn.execute("set local role rifs_api")
        conn.execute("select * from api.ingest_status").fetchall()
        _expect(conn, "select * from ops.ingest_run", "42501")


# --- 0006: forecast provenance, scenarios, skill view, forecast role ---

_FC_TABLES = ("fc.run", "fc.rain", "fc.inflow", "fc.level", "fc.lake_evaporation")


def test_forecast_role_writes_fc_only():
    with _tx() as conn:
        has = lambda t, p: conn.execute("select has_table_privilege('rifs_forecast', %s, %s)", (t, p)).fetchone()[0]
        for t in _FC_TABLES:
            assert has(t, "insert"), t
            assert not has(t, "delete") and not has(t, "truncate"), f"rifs_forecast may not delete from {t}"
        assert has("fc.run", "update") and has("fc.run", "select")
        for t in ("fc.rain", "fc.inflow", "fc.level", "fc.lake_evaporation"):
            # the runner never reads child rows back: insert only
            assert not has(t, "update") and not has(t, "select"), t
        assert has("api.reservoir_daily", "select")
        for t in ("api.forecast_latest", "api.forecast_skill", "api.ingest_status", "obs.reading", "der.inflow", "ops.audit", "ref.subbasin"):
            assert not has(t, "select"), f"rifs_forecast must not read {t}"
        conn.execute("set local role rifs_forecast")
        run = _run(conn, "2026-07-10 00:00+00", status="running", state='{"checkpoint": {}}', inputs='{"cwc_day": "2026-07-10"}')
        conn.execute("insert into fc.rain values (%s, 'catchment', '2026-07-11 02:30+00', -1, 12.5)", (run,))
        conn.execute("insert into fc.inflow values (%s, '2026-07-11 02:30+00', -1, 300.0)", (run,))
        conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan) "
                     "values (%s, '2026-07-11 02:30+00', -1, 650.0, 2000.0, 'no_spill')", (run,))
        conn.execute("update fc.run set status = 'ok' where id = %s", (run,))
        assert conn.execute("select status from fc.run where id = %s", (run,)).fetchone()[0] == "ok"
        conn.execute("select * from api.reservoir_daily limit 1").fetchall()
        _expect(conn, "insert into obs.reading (station_id, code, obs_time, value) values ('032-UKDPUNE', 'HHS', %s, 1)", "42501", (T0,))
        _expect(conn, "insert into der.inflow (day, method_version, inflow_cumecs) values (%s, 'zz-test', 1)", "42501", (DAY,))
        _expect(conn, "delete from fc.run where id = %s", "42501", (run,))
        _expect(conn, "update fc.inflow set value_cumecs = 1", "42501")
        _expect(conn, "select * from obs.reading limit 1", "42501")
        _expect(conn, "select * from fc.inflow limit 1", "42501")


# the runner's fc.run upserts (forecast_run.SQL_UPSERT_OK / SQL_UPSERT_FAILED), verbatim in shape
_UPSERT_OK = ("insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, state, inputs) "
              "values ('zz-test-model', now(), 'v1', 'ok', %s, '{}'::jsonb, '{}'::jsonb) "
              "on conflict (model, model_run_utc, pipeline_version) do update "
              "set issued_at = excluded.issued_at, status = excluded.status, state = excluded.state, inputs = excluded.inputs "
              "where fc.run.status <> 'ok' returning id")
_UPSERT_FAILED = ("insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, state, inputs) "
                  "values ('zz-test-model', now(), 'v1', 'failed', %s, null, '{\"error_tag\": \"x\"}'::jsonb) "
                  "on conflict (model, model_run_utc, pipeline_version) do update "
                  "set issued_at = excluded.issued_at, status = 'failed', state = null, inputs = excluded.inputs "
                  "where fc.run.status <> 'ok'")


def test_forecast_role_cannot_update_ok_runs():
    # M5: the RLS update policy is `using (status <> 'ok')`: an ok run is final even if the code's guard were lost
    with _tx() as conn:
        conn.execute("set local role rifs_forecast")
        ok = _run(conn, "2026-07-10 00:00+00", inputs='{"cwc_day": "2026-07-10"}')
        failed = _run(conn, "2026-07-11 00:00+00", status="failed")
        # a direct update of an ok row matches no row (RLS filters it); a non-ok row is updatable
        assert conn.execute("update fc.run set inputs = '{}'::jsonb where id = %s", (ok,)).rowcount == 0
        assert conn.execute("update fc.run set status = 'ok' where id = %s", (failed,)).rowcount == 1
        assert conn.execute("select inputs from fc.run where id = %s", (ok,)).fetchone()[0] == {"cwc_day": "2026-07-10"}
        # an upsert onto an ok model run is refused outright: Postgres checks the UPDATE policy's USING on the
        # conflicting row before the DO UPDATE ... WHERE (live finding, 2026-12-13). The runner never gets here:
        # it reads the run status first and skips an ok run (forecast_run.py), and the workflow's concurrency
        # group stops two runs racing. A race would fail loudly and leave the ok run untouched.
        _expect(conn, _UPSERT_OK, "42501", ("2026-07-10 00:00+00",))
        _expect(conn, _UPSERT_FAILED, "42501", ("2026-07-10 00:00+00",))
        # a failed run is re-used in place and becomes ok
        again = _run(conn, "2026-07-12 00:00+00", status="failed")
        assert conn.execute(_UPSERT_OK, ("2026-07-12 00:00+00",)).fetchone()[0] == again
        assert conn.execute("select status from fc.run where id = %s", (ok,)).fetchone()[0] == "ok"


def test_two_scenarios_per_valid_time():
    with _tx() as conn:
        run = _run(conn, "2026-07-10 00:00+00")
        vt = "2026-07-11 02:30+00"
        conn.execute("insert into fc.inflow values (%s, %s, -1, 300.0)", (run, vt))
        for plan, level in (("current_release", 650.0), ("no_spill", 651.0)):
            conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan) "
                         "values (%s, %s, -1, %s, 2000.0, %s)", (run, vt, level, plan))
        lvl = "insert into fc.level (run_id, valid_time, quantile_pct, level_m, release_plan) values (%s, %s, -1, 650.0, {})"
        _expect(conn, lvl.format("'gates_open'"), "23514", (run, vt))
        _expect(conn, lvl.format("null"), "23502", (run, vt))
        _expect(conn, lvl.format("'no_spill'"), "23505", (run, vt))
        rows = conn.execute("select release_plan, inflow_cumecs, level_m from api.forecast_latest "
                            "where model = 'zz-test-model' order by release_plan nulls first").fetchall()
        # inflow and levels are unioned, not joined: one row per (valid_time, quantile_pct, release_plan), nothing multiplies
        assert rows == [(None, 300.0, None), ("current_release", None, 650.0), ("no_spill", None, 651.0)], rows


def test_unique_model_run():
    with _tx() as conn:
        _run(conn, "2026-07-10 00:00+00", issued_at="2026-07-10 06:00+00")
        _run(conn, "2026-07-10 00:00+00", version="v2", issued_at="2026-07-10 07:00+00")  # forced rerun: new version
        _expect(conn, "insert into fc.run (model, model_run_utc, issued_at, pipeline_version, status) "
                      "values ('zz-test-model', '2026-07-10 00:00+00', '2026-07-10 08:00+00', 'v1', 'ok')", "23505")
        _expect(conn, "insert into fc.run (model, issued_at, pipeline_version, status) "
                      "values ('zz-test-model', '2026-07-10 09:00+00', 'v3', 'ok')", "23502")


def test_latest_hides_failed_and_state():
    with _tx() as conn:
        cols = [r[0] for r in conn.execute("select column_name from information_schema.columns "
                                           "where table_schema = 'api' and table_name = 'forecast_latest' order by ordinal_position").fetchall()]
        assert cols == ["model", "model_run_utc", "issued_at", "pipeline_version", "valid_time", "cwc_day", "lead_day",
                        "quantile_pct", "inflow_cumecs", "release_plan", "level_m", "storage_mcm", "label", "disclaimer_key",
                        "flags", "current_release_cumecs"], cols
        for view in ("forecast_latest", "forecast_skill"):
            leaked = conn.execute("select column_name from information_schema.columns where table_schema = 'api' and table_name = %s "
                                  "and column_name in ('state', 'inputs')", (view,)).fetchall()
            assert not leaked, f"api.{view} exposes {leaked}"
        vt = "2026-07-12 02:30+00"
        good = _run(conn, "2026-07-10 00:00+00", issued_at="2026-07-10 06:00+00", state='{"checkpoint": {"s": 1}}')
        # a late rerun of an older model run: newest by issued_at, but model_run_utc decides
        late = _run(conn, "2026-07-09 00:00+00", issued_at="2026-07-11 06:00+00")
        failed = _run(conn, "2026-07-11 00:00+00", status="failed", issued_at="2026-07-11 07:00+00", inputs='{"error_tag": "x"}')
        for run, value in ((good, 10.0), (late, 20.0), (failed, 30.0)):
            conn.execute("insert into fc.inflow values (%s, %s, -1, %s)", (run, vt, value))
        rows = conn.execute("select inflow_cumecs, model_run_utc = '2026-07-10 00:00+00' from api.forecast_latest where model = 'zz-test-model'").fetchall()
        assert rows == [(10.0, True)], rows


def test_latest_flags_are_whitelisted():
    # run flags come only from inputs->'flags' through a whitelist; level rows add their own whitelisted row flags
    with _tx() as conn:
        typ = conn.execute("select data_type from information_schema.columns where table_schema = 'api' "
                           "and table_name = 'forecast_latest' and column_name = 'flags'").fetchone()
        assert typ == ("ARRAY",), typ
        inputs = ('{"flags": ["provisional_forcing", "start_lag", "secret_flag", "missing_release", "stale_start"], '
                  '"hhs_m": 650.0, "error_tag": "x"}')
        run = _run(conn, "2026-07-10 00:00+00", inputs=inputs, state='{"checkpoint": {"s": 1}}')
        vt = "2026-07-11 02:30+00"
        conn.execute("insert into fc.inflow values (%s, %s, -1, 300.0)", (run, vt))
        conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan, flags) "
                     "values (%s, %s, -1, 660.0, 2900.0, 'no_spill', '{above_frl,internal_x}')", (run, vt))
        conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan) "
                     "values (%s, %s, -1, 650.0, 2000.0, 'current_release')", (run, vt))
        rows = conn.execute("select release_plan, flags from api.forecast_latest where model = 'zz-test-model' "
                            "order by release_plan nulls first").fetchall()
        run_flags = ["missing_release", "provisional_forcing", "stale_start", "start_lag"]
        assert rows == [(None, run_flags), ("current_release", run_flags), ("no_spill", run_flags + ["above_frl"])], rows
        # inputs without a flags array (e.g. a run before this key existed): empty, never an error
        other = _run(conn, "2026-07-12 00:00+00", inputs='{"flags": "not-an-array"}')
        conn.execute("insert into fc.inflow values (%s, '2026-07-13 02:30+00', -1, 1.0)", (other,))
        assert conn.execute("select flags from api.forecast_latest where model = 'zz-test-model'").fetchall() == [([],)]


def test_latest_exposes_only_the_release_number_of_inputs():
    # I2: the measured release held in current_release is public (number only); any non-number becomes NULL
    with _tx() as conn:
        typ = conn.execute("select data_type from information_schema.columns where table_schema = 'api' "
                           "and table_name = 'forecast_latest' and column_name = 'current_release_cumecs'").fetchone()
        assert typ == ("double precision",), typ
        run = _run(conn, "2026-07-10 00:00+00", inputs='{"fol_cumecs": 1234.5, "hhs_m": 650.0, "error_tag": "x"}')
        conn.execute("insert into fc.inflow values (%s, '2026-07-11 02:30+00', -1, 300.0)", (run,))
        assert conn.execute("select current_release_cumecs from api.forecast_latest where model = 'zz-test-model'").fetchall() == [(1234.5,)]
        for i, bad in enumerate(('{"fol_cumecs": null}', '{"fol_cumecs": "1234.5"}', '{}')):
            other = _run(conn, f"2026-07-1{2 + i} 00:00+00", inputs=bad)  # newer model run: becomes the latest
            conn.execute("insert into fc.inflow values (%s, '2026-07-20 02:30+00', -1, 1.0)", (other,))
            got = conn.execute("select current_release_cumecs from api.forecast_latest where model = 'zz-test-model'").fetchall()
            assert got == [(None,)], (bad, got)


def test_cwc_day_and_lead_day_pinned():
    # run 2026-07-10T00Z, valid 2026-07-11T02:30Z (= 08:00 IST, end of CWC day 2026-07-11) -> cwc_day 2026-07-11, lead 0
    with _tx() as conn:
        run = _run(conn, "2026-07-10 00:00+00")
        conn.execute("insert into fc.inflow values (%s, '2026-07-11 02:30+00', -1, 1.0)", (run,))
        conn.execute("insert into fc.inflow values (%s, '2026-07-14 02:30+00', -1, 4.0)", (run,))
        rows = conn.execute("select cwc_day, lead_day from api.forecast_latest where model = 'zz-test-model' order by valid_time").fetchall()
        assert rows == [(dt.date(2026, 7, 11), 0), (dt.date(2026, 7, 14), 3)], rows


def test_skill_pairs_lead_with_cwc_day():
    with _tx() as conn:
        # T0 = 1960-01-01 02:30Z = 08:00 IST: CWC day 1960-01-01, as in api.reservoir_daily
        _reading(conn, "HHS", T0, 650.0, "1960-01-02 10:00+00")
        _reading(conn, "FIN", T0, 120.0, "1960-01-02 10:00+00")
        conn.execute("insert into der.inflow (day, method_version, inflow_cumecs, flags) values (%s, 'wb-1', -5, '{negative_inflow}')", (DAY,))
        r0 = _run(conn, "1959-12-31 00:00+00")                     # lead 0 for 1960-01-01
        r1 = _run(conn, "1959-12-30 00:00+00")                     # lead 1 for 1960-01-01 (every ok run, not just the latest)
        bad = _run(conn, "1959-12-29 00:00+00", status="failed")   # never paired
        for run in (r0, r1, bad):
            conn.execute("insert into fc.inflow values (%s, %s, -1, 100.0)", (run, T0))
            conn.execute("insert into fc.inflow values (%s, %s, 90, 999.0)", (run, T0))   # band: not paired
            conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, release_plan) values (%s, %s, -1, 651.0, 'current_release')", (run, T0))
            conn.execute("insert into fc.level (run_id, valid_time, quantile_pct, level_m, release_plan) values (%s, %s, -1, 659.0, 'no_spill')", (run, T0))
        conn.execute("insert into fc.inflow values (%s, '1960-01-02 02:30+00', -1, 100.0)", (r0,))  # no reading that day: no row
        rows = conn.execute(
            "select run_id, lead_day, cwc_day, inflow_fc, level_fc, level_hhs, inflow_fin, inflow_derived, derived_flags, label "
            "from api.forecast_skill where model = 'zz-test-model' order by lead_day").fetchall()
        want = [(run, lead, dt.date(1960, 1, 1), 100.0, 651.0, 650.0, 120.0, -5.0, ["negative_inflow"], "forecast_vs_measured")
                for run, lead in ((r0, 0), (r1, 1))]
        assert rows == want, rows


def test_api_cannot_read_fc_tables():
    with _tx() as conn:
        conn.execute("set local role rifs_api")
        for t in _FC_TABLES:
            _expect(conn, f"select * from {t} limit 1", "42501")
        conn.execute("select * from api.forecast_latest").fetchall()
        conn.execute("select * from api.forecast_skill limit 1").fetchall()


def test_catchment_subbasin_seeded():
    _url()
    _upgrade()
    with _connect() as conn:
        row = conn.execute("select area_km2, geom is null from ref.subbasin where code = 'catchment'").fetchone()
        assert row == (895.25, True), row


def test_nineteen_subbasins_seeded():
    with _tx() as conn:
        n, area = conn.execute("select count(*), sum(area_km2) from ref.subbasin where code ~ '^U-[0-9]{2}$'").fetchone()
        assert n == 19 and abs(area - 895.25) < 0.1, (n, area)  # the units tile the lumped catchment


def test_forecast_role_upserts_lake_evaporation():
    with _tx() as conn:
        conn.execute("set local role rifs_forecast")
        sql = ("insert into der.lake_evaporation (day, ew_mm, lake_area_km2, volume_mcm, method_version) values (%s, %s, null, null, 'zz-test') "
               "on conflict (day, method_version) do update set ew_mm = excluded.ew_mm, computed_at = now()")
        conn.execute(sql, (DAY, 4.0))
        conn.execute(sql, (DAY, 5.0))
        assert conn.execute("select ew_mm from der.lake_evaporation where method_version = 'zz-test'").fetchall() == [(5.0,)]
        _expect(conn, "delete from der.lake_evaporation", "42501")
        _expect(conn, sql, "23514", (DAY, -1.0))


def test_rain_daily_takes_the_morning_reading_and_keeps_null():
    with _tx() as conn:
        _reading(conn, "MPS", "2099-07-10 03:00+00", 88, "2099-07-10 05:00+00")
        _reading(conn, "MPS", "2099-07-10 03:00+00", 90, "2099-07-10 06:00+00")  # corrected later
        _reading(conn, "MPS", "2099-07-10 11:30+00", 5, "2099-07-10 12:00+00")  # 17:00 IST: not the daily total
        _reading(conn, "MPS", "2099-07-11 03:00+00", None, "2099-07-11 05:00+00")
        conn.execute("set local role rifs_api")
        rows = conn.execute("select day, rain_mm, label from api.rain_daily where day >= '2099-07-01' order by day").fetchall()
        assert rows == [(dt.date(2099, 7, 10), 90.0, "measured"), (dt.date(2099, 7, 11), None, "measured")], rows


def test_forecast_rain_latest_shows_units_and_evaporation_of_the_newest_run():
    with _tx() as conn:
        for day, mm in ((10, 1.0), (11, 12.5)):
            run = _run(conn, f"2099-07-{day} 00:00+00")
            for code in ("catchment", "U-01"):
                conn.execute("insert into fc.rain values (%s, %s, '2099-07-12 02:30+00', -1, %s)", (run, code, mm))
            conn.execute("insert into fc.lake_evaporation values (%s, '2099-07-12 02:30+00', 4.2, 0.4)", (run,))
        conn.execute("set local role rifs_api")
        rows = conn.execute("select cwc_day, lead_day, subbasin, rain_mm, evaporation_mm from api.forecast_rain_latest "
                            "where model = 'zz-test-model' order by subbasin nulls last").fetchall()
        d = dt.date(2099, 7, 12)
        assert sorted(rows, key=str) == sorted([(d, 0, "catchment", 12.5, None), (d, 0, "U-01", 12.5, None), (d, 0, None, None, 4.2)], key=str), rows


if __name__ == "__main__":
    sys.path.insert(0, str(MIGRATIONS))
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            try:
                fn()
            except Skip as s:
                print("SKIP", name, "-", s)
            else:
                print("ok", name)
