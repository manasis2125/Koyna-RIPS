"""foundation: postgis, schemas, roles, ref tables

Revision ID: 0001
Revises:
Create Date: 2026-12-06
"""
import sqlfile

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0001_foundation.sql", "76c67fb152619901ce58e3ad2893384e57a0dd84cea87c1c26bb9f24b09509be")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
