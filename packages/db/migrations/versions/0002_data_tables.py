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
    sqlfile.run("0002_data_tables.sql", "8e67f819b0ddd692e9e8ff5fee71cf959c0dc72275f1dec44f4ee79cf5a207d0")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
