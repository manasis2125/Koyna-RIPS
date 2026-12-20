"""19 sub-basins, lake evaporation, public rain and evaporation views

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-19
"""
import sqlfile

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0009_rain_evaporation.sql", "fbda68e6a304c3d2ab24141f84020bd4ffb38d6572a6636f285370f82b0b623f")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
