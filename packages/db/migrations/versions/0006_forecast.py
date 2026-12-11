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
    sqlfile.run("0006_forecast.sql", "bd46f098e5235275f76a7b86669332a7ddad4cd4326d47c2b56601d9e01ca484")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
