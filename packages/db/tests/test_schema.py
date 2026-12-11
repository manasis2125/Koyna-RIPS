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
        conn.execute("grant rifs_api, rifs_ingest, rifs_admin to current_user")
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


HEAD = "0005"  # latest revision; bump with each new revision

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
        old = conn.execute("insert into fc.run (model, issued_at, pipeline_version, status) values ('zz-test-model', '2026-07-01 00:00+00', 'v1', 'ok') returning id").fetchone()[0]
        new = conn.execute("insert into fc.run (model, issued_at, pipeline_version, status) values ('zz-test-model', '2026-07-02 00:00+00', 'v1', 'failed') returning id").fetchone()[0]
        conn.execute("insert into fc.inflow values (%s, '2026-07-03 00:00+00', 50, 10.0)", (old,))
        conn.execute("insert into fc.inflow values (%s, '2026-07-03 00:00+00', 50, 99.0)", (new,))
        rows = conn.execute("select inflow_cumecs, label, disclaimer_key, pipeline_version from api.forecast_latest where model = 'zz-test-model'").fetchall()
        assert rows == [(10.0, "forecast", "not_official_warning", "v1")], rows


def test_bad_quantile_is_check_violation():
    with _tx() as conn:
        run = conn.execute("insert into fc.run (model, issued_at, pipeline_version, status) values ('zz-test-model', now(), 'v1', 'ok') returning id").fetchone()[0]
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
        rows = dict(conn.execute("select rolname, rolcanlogin from pg_roles where rolname in ('rifs_ingest','rifs_api','rifs_admin')").fetchall())
        assert set(rows) == {"rifs_ingest", "rifs_api", "rifs_admin"}, rows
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
        run = conn.execute("insert into fc.run (model, issued_at, pipeline_version, status) values ('zz-test-model', now(), 'v1', 'ok') returning id").fetchone()[0]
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
