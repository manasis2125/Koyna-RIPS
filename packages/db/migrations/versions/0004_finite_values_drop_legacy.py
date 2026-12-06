"""finite-value checks on numeric value columns; drop legacy ops.schema_migrations

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-06
"""
import sqlfile

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0004_finite_values_drop_legacy.sql", "9596a149664739ad96349af5789deed4918e464b77293d79ef0c7a85faa9252d")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
