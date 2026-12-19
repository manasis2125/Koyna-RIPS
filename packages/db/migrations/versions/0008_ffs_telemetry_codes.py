"""allow the sub-daily CWC FFS telemetry codes (HHT, IPC, MPM, BAT) in obs.reading

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-19
"""
import sqlfile

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0008_ffs_telemetry_codes.sql", "b949a0a7dc2bcf623177cd2980a6c4b6e0f575ca2072c6a934732d721d0edd1c")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
