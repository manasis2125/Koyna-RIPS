"""slice 2A forecast: fc.run provenance, two release scenarios, catchment seed, rifs_forecast role, forecast views

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-11
"""
import sqlfile

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0006_forecast.sql", "c3b6025aece6fb0712b67e3c8c3aafa1f4d5d4d7f8b868989d012dee1aa575dd")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
