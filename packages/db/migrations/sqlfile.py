"""Run pinned raw-SQL migration files from Alembic revisions.

Why: the SQL is the reviewed artefact. Each revision pins the SHA-256 of its .sql file, and the pin
is checked only when Alembic executes that revision (a fresh database or a new revision). Revisions
already applied are never re-run, so this check alone cannot detect an edit to an applied file; the
frozen-pin test in tests/test_migrations.py (run in CI) guards that.
"""
import hashlib
from pathlib import Path

from alembic import context, op
import sqlalchemy as sa

SQL_DIR = Path(__file__).resolve().parent / "sql"


def sha256(path: Path) -> str:
    """Hex SHA-256 of the file text with CRLF normalised to LF (stable across Windows checkouts)."""
    text = Path(path).read_bytes().decode("utf-8").replace("\r\n", "\n")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read(name: str, expected_sha256: str) -> str:
    """Return the LF-normalised text of migrations/sql/<name> after verifying its pinned checksum."""
    path = SQL_DIR / name
    actual = sha256(path)
    if actual != expected_sha256:
        raise RuntimeError(f"{name}: checksum mismatch, expected {expected_sha256}, found {actual}")
    return path.read_bytes().decode("utf-8").replace("\r\n", "\n")


def offline_statement(sql: str):
    """`--sql` rendering: colons escaped so text() finds no bind params and emits the SQL verbatim."""
    return sa.text(sql.replace(":", "\\:"))


def run(name: str, expected_sha256: str) -> None:
    """Execute migrations/sql/<name> after verifying its pinned checksum.

    Why not op.execute(str): that goes through text(), which parses `:name` as bind params and
    breaks JSON literals, comments and $$ bodies. Online we use exec_driver_sql with the
    `no_parameters` execution option: SQLAlchemy then takes the `do_execute_no_params` branch
    (engine/base.py `_exec_single_context`) and calls `cursor.execute(sql)` with no params, so
    psycopg3 uses the simple protocol and accepts multi-statement files (it rejects those when
    parameters are passed). Offline we emit escaped text() so the output is the literal SQL.
    """
    sql = read(name, expected_sha256)
    if context.is_offline_mode():
        op.execute(offline_statement(sql))
    else:
        op.get_bind().exec_driver_sql(sql, execution_options={"no_parameters": True})
