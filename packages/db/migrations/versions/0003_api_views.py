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
    sqlfile.run("0003_api_views.sql", "b46497f704a90891818408f93f972f67d1e70c441388063408888522f38a2d44")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
