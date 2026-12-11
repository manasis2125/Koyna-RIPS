"""slice 1: station seed, ingest_run.counts, api.ingest_status, rifs_ingest read grant

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-06
"""
import sqlfile

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0005_slice1_ingest.sql", "2a7952d3b02dae09c199d1301fd40d962d8084bc48c45a033640b0787aab47a6")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
