"""Alembic environment: raw-SQL migrations on the direct Neon URL, serialised by an advisory lock.

Why: migrations must use the direct (unpooled) connection (pooled PgBouncer breaks session locks);
the URL comes from the environment only and is never printed or logged.
"""
import os
import sys
from pathlib import Path

from alembic import context
from sqlalchemy import create_engine, pool, text

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # lets revisions `import sqlfile`

LOCK_KEY = 727001001  # arbitrary app-wide key for pg_advisory_lock
config = context.config


def _load_env_local() -> None:
    """Load repo-root .env.local into os.environ (never overriding, never printing)."""
    path = HERE.parents[2] / ".env.local"
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        if "=" not in line:
            continue
        key, _, val = line.partition("=")
        key, val = key.strip(), val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        os.environ.setdefault(key, val)


def _url() -> str:
    """Direct URL: TEST_DATABASE_URL under `-x test=1`, else DATABASE_URL_UNPOOLED. Errors name the variable only."""
    _load_env_local()
    var = "TEST_DATABASE_URL" if context.get_x_argument(as_dictionary=True).get("test") == "1" else "DATABASE_URL_UNPOOLED"
    url = os.environ.get(var)
    if not url:
        raise RuntimeError(f"{var} is not set")
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _configure(**kw) -> None:
    context.configure(
        target_metadata=None,
        transaction_per_migration=True,
        version_table_schema="ops",
        **kw,
    )


def run_migrations_offline() -> None:
    """`--sql` mode: needs no env var and never connects. The advisory lock and `create schema ops`
    are emitted as SQL (the schema is needed before the version table); the lock is a session
    lock only meaningful online, so it is omitted here."""
    _configure(
        url="postgresql+psycopg://",  # dialect placeholder only
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        include_schemas=True,
    )
    with context.begin_transaction():
        context.execute("create schema if not exists ops")
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_url(), poolclass=pool.NullPool)
    with engine.connect() as conn:
        conn.execute(text("select pg_advisory_lock(:k)"), {"k": LOCK_KEY})
        try:
            conn.execute(text("create schema if not exists ops"))
            conn.commit()
            _configure(connection=conn)
            context.run_migrations()
        finally:
            conn.rollback()
            conn.execute(text("select pg_advisory_unlock(:k)"), {"k": LOCK_KEY})
            conn.commit()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
