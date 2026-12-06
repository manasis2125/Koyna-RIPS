"""Run pinned raw-SQL migration files from Alembic revisions.

Why: the SQL is the reviewed artefact. Each revision pins the SHA-256 of its .sql file, so an
edited-after-the-fact migration fails loudly instead of silently diverging from what was applied.
"""
import hashlib
from pathlib import Path

from alembic import op

SQL_DIR = Path(__file__).resolve().parent / "sql"


def sha256(path: Path) -> str:
    """Hex SHA-256 of the file text with CRLF normalised to LF (stable across Windows checkouts)."""
    text = Path(path).read_bytes().decode("utf-8").replace("\r\n", "\n")
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def run(name: str, expected_sha256: str) -> None:
    """Execute migrations/sql/<name> after verifying its pinned checksum."""
    path = SQL_DIR / name
    actual = sha256(path)
    if actual != expected_sha256:
        raise RuntimeError(f"{name}: checksum mismatch, expected {expected_sha256}, found {actual}")
    op.execute(path.read_bytes().decode("utf-8").replace("\r\n", "\n"))
