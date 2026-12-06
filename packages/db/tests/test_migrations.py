"""Migration scaffold guards (no DB). Run: python packages/db/tests/test_migrations.py"""
import re
import sys
import tempfile
from pathlib import Path
from unittest import mock

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
sys.path.insert(0, str(MIGRATIONS))
import sqlfile  # noqa: E402


def test_sha256_ignores_line_endings():
    with tempfile.TemporaryDirectory() as d:
        a, b = Path(d) / "a.sql", Path(d) / "b.sql"
        a.write_bytes(b"select 1;\nselect 2;\n")
        b.write_bytes(b"select 1;\r\nselect 2;\r\n")
        assert sqlfile.sha256(a) == sqlfile.sha256(b)


def test_run_rejects_wrong_hash_and_names_file():
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "9999_x.sql").write_text("select 1;\n", encoding="utf-8")
        with mock.patch.object(sqlfile, "SQL_DIR", Path(d)), mock.patch.object(sqlfile.op, "execute") as ex:
            try:
                sqlfile.run("9999_x.sql", "0" * 64)
            except RuntimeError as e:
                assert "9999_x.sql: checksum mismatch" in str(e)
            else:
                raise AssertionError("expected RuntimeError")
            ex.assert_not_called()
            sqlfile.run("9999_x.sql", sqlfile.sha256(Path(d) / "9999_x.sql"))
            ex.assert_called_once_with("select 1;\n")


def test_revisions_chain_and_pins_match_sql():
    """Zero revisions is fine; otherwise ids 4-digit, chain gap/fork-free, pins equal file hashes."""
    revs = {}
    for f in sorted((MIGRATIONS / "versions").glob("*.py")):
        src = f.read_text(encoding="utf-8")
        rev = re.search(r'^revision\s*=\s*"(\d{4})"', src, re.M)
        down = re.search(r'^down_revision\s*=\s*(None|"(\d{4})")', src, re.M)
        run = re.search(r'sqlfile\.run\(\s*"([^"]+)",\s*"([0-9a-f]{64})"', src)
        assert rev and down and run, f"{f.name}: missing revision/down_revision/sqlfile.run"
        assert f.name.startswith(rev.group(1) + "_"), f"{f.name}: filename/revision mismatch"
        assert rev.group(1) not in revs, f"{f.name}: duplicate revision"
        revs[rev.group(1)] = (down.group(2), run.group(1), run.group(2))
    ids = sorted(revs)
    for i, r in enumerate(ids):
        assert int(r) == i + 1, f"gap in revision ids at {r}"
        assert revs[r][0] == (ids[i - 1] if i else None), f"{r}: down_revision breaks the chain"
        name, pin = revs[r][1], revs[r][2]
        assert sqlfile.sha256(MIGRATIONS / "sql" / name) == pin, f"{name}: pinned hash != file hash"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
