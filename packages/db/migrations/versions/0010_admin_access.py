"""admin access with roles, run steps, API request counts

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-20
"""
import sqlfile

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    sqlfile.run("0010_admin_access.sql", "df669806d0ad239a4d0b31b93cea7f849312508e2525ce291655daf8165e4487")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
