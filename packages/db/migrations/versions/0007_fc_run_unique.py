"""drop the stale 0002 fc.run unique key on issued_at (identity is model_run_utc since 0006)

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-13
"""
import sqlfile

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0007_fc_run_unique.sql", "70d84e5e7644c1fafcdbd204130c604d54e755b704736eacf5aa2e0fe2cbdcd0")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
