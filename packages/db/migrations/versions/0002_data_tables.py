"""data tables: obs, der, fc, ops

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-06
"""
import sqlfile

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0002_data_tables.sql", "1778d26ef3dfa904e5c1cc9b7e96992311418f72b8a4351cd513ef363bc7fb1a")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
