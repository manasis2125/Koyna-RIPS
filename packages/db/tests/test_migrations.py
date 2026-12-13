"""Migration scaffold guards (no DB). Run: python packages/db/tests/test_migrations.py"""
import re
import sys
import tempfile
from pathlib import Path
from unittest import mock

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
sys.path.insert(0, str(MIGRATIONS))
import sqlalchemy as sa  # noqa: E402
from alembic.config import Config  # noqa: E402
from alembic.script import ScriptDirectory  # noqa: E402
from sqlalchemy.dialects import postgresql  # noqa: E402

import sqlfile  # noqa: E402

TRICKY_SQL = """-- note :foo
select '{"a":1}'::jsonb, 1::int;
create function f() returns int language sql as $$ select :y $$;
"""


def test_sha256_ignores_line_endings():
    with tempfile.TemporaryDirectory() as d:
        a, b = Path(d) / "a.sql", Path(d) / "b.sql"
        a.write_bytes(b"select 1;\nselect 2;\n")
        b.write_bytes(b"select 1;\r\nselect 2;\r\n")
        assert sqlfile.sha256(a) == sqlfile.sha256(b)


def test_run_rejects_wrong_hash_and_names_file():
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "9999_x.sql").write_text("select 1;" + chr(10), encoding="utf-8")
        with mock.patch.object(sqlfile, "SQL_DIR", Path(d)), mock.patch.object(sqlfile.op, "execute") as ex:
            try:
                sqlfile.run("9999_x.sql", "0" * 64)
            except RuntimeError as e:
                assert "9999_x.sql: checksum mismatch" in str(e)
            else:
                raise AssertionError("expected RuntimeError")
            ex.assert_not_called()


def test_offline_rendering_is_literal_sql():
    stmt = sqlfile.offline_statement(TRICKY_SQL)
    compiled = stmt.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    assert str(compiled) == TRICKY_SQL
    assert not compiled.params


class _Cursor:
    def __init__(self, log):
        self.log = log
        self.description = None
        self.rowcount = -1

    def execute(self, *args):
        self.log.append(args)

    def close(self):
        pass


class _Conn:
    def __init__(self, log):
        self.log = log

    def cursor(self, *a, **k):
        return _Cursor(self.log)

    def commit(self):
        pass

    def rollback(self):
        pass

    def close(self):
        pass


def test_online_run_sends_whole_file_without_params():
    """no_parameters => do_execute_no_params => cursor.execute(sql): simple protocol, multi-statement OK."""
    log: list = []
    engine = sa.create_engine("postgresql+psycopg://", creator=lambda: _Conn(log), _initialize=False)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "9999_x.sql").write_text(TRICKY_SQL, encoding="utf-8")
        pin = sqlfile.sha256(Path(d) / "9999_x.sql")
        with engine.connect() as conn, mock.patch.object(sqlfile, "SQL_DIR", Path(d)),                 mock.patch.object(sqlfile.context, "is_offline_mode", return_value=False),                 mock.patch.object(sqlfile.op, "get_bind", return_value=conn):
            sqlfile.run("9999_x.sql", pin)
    assert log == [(TRICKY_SQL,)], log


def test_revisions_chain_and_pins_match_sql():
    """Zero revisions is fine; otherwise ids 4-digit, chain gap/fork-free, pins equal file hashes."""
    revs = {}
    for f in sorted((MIGRATIONS / "versions").glob("*.py")):
        src = f.read_text(encoding="utf-8")
        rev = re.search(r"""^revision\s*=\s*["'](\d{4})["']""", src, re.M)
        down = re.search(r"""^down_revision\s*=\s*(None|["'](\d{4})["'])""", src, re.M)
        run = re.search(r"""sqlfile\.run\(\s*["']([^"']+)["'],\s*["']([0-9a-f]{64})["']""", src)
        assert rev and down and run, f"{f.name}: missing revision/down_revision/sqlfile.run"
        assert f.name.startswith(rev.group(1) + "_"), f"{f.name}: filename/revision mismatch"
        assert run.group(1).startswith(rev.group(1) + "_"), f"{f.name}: SQL name must start with its revision id"
        assert rev.group(1) not in revs, f"{f.name}: duplicate revision"
        revs[rev.group(1)] = (down.group(2), run.group(1), run.group(2))
    ids = sorted(revs)
    for i, r in enumerate(ids):
        assert int(r) == i + 1, f"gap in revision ids at {r}"
        assert revs[r][0] == (ids[i - 1] if i else None), f"{r}: down_revision breaks the chain"
        name, pin = revs[r][1], revs[r][2]
        assert sqlfile.sha256(MIGRATIONS / "sql" / name) == pin, f"{name}: pinned hash != file hash"
    used = {v[1] for v in revs.values()}
    orphans = {p.name for p in (MIGRATIONS / "sql").glob("*.sql")} - used
    assert not orphans, f"orphan SQL files without a revision: {sorted(orphans)}"


# Once a revision is applied to production, its entry here may never change; a schema change
# needs a new revision. (0001-0004 applied to Neon production 2026-12-06.)
FROZEN_PINS = {
    "0001": "76c67fb152619901ce58e3ad2893384e57a0dd84cea87c1c26bb9f24b09509be",
    "0002": "8e67f819b0ddd692e9e8ff5fee71cf959c0dc72275f1dec44f4ee79cf5a207d0",
    "0003": "b46497f704a90891818408f93f972f67d1e70c441388063408888522f38a2d44",
    "0004": "9596a149664739ad96349af5789deed4918e464b77293d79ef0c7a85faa9252d",
    "0005": "2a7952d3b02dae09c199d1301fd40d962d8084bc48c45a033640b0787aab47a6",
    "0006": "bd810a6cd00d65fa42502c65c095fde4f7bb5fe788cebeb339df1891a9d05b60",
    "0007": "70d84e5e7644c1fafcdbd204130c604d54e755b704736eacf5aa2e0fe2cbdcd0",
}


def test_applied_revisions_are_frozen():
    for rev, frozen in FROZEN_PINS.items():
        sql_files = list((MIGRATIONS / "sql").glob(f"{rev}_*.sql"))
        py_files = list((MIGRATIONS / "versions").glob(f"{rev}_*.py"))
        assert len(sql_files) == 1 and len(py_files) == 1, f"{rev}: expected one sql and one version file"
        assert sqlfile.sha256(sql_files[0]) == frozen, f"{sql_files[0].name}: applied SQL was edited"
        run = re.search(r"""sqlfile\.run\(\s*["']([^"']+)["'],\s*["']([0-9a-f]{64})["']""", py_files[0].read_text(encoding="utf-8"))
        assert run and run.group(2) == frozen, f"{py_files[0].name}: pinned hash differs from the frozen value"


def test_script_directory_single_linear_head():
    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS))
    script = ScriptDirectory.from_config(cfg)
    heads = script.get_heads()
    assert len(heads) <= 1, f"multiple heads: {heads}"
    revisions = list(script.walk_revisions())
    for rev in revisions:
        assert not isinstance(rev.down_revision, tuple), f"{rev.revision}: merge revision not allowed"
    assert len(revisions) == len(list((MIGRATIONS / "versions").glob("*.py")))


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
