"""public api views: api.reservoir_daily, api.forecast_latest

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-06
"""
import sqlfile

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0003_api_views.sql", "928477ab6f645a0d2e919bf026c120fca93b0db5e56e3b0c04182c971e1b3d5b")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
