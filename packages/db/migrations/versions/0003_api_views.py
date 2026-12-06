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
    sqlfile.run("0003_api_views.sql", "4e77c1a7a4887e7996ebdab77d798c5d948820cf4b442c2f22c1e504740be02e")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
