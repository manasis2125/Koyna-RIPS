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
    sqlfile.run("0005_slice1_ingest.sql", "d2149ffbc99de6f90fddf2f398284a8072180b4bb1d7e9c70b123024d6a183b7")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
