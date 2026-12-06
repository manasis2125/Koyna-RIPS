"""${message}

Revision ID: ${up_revision}
Revises: ${down_revision | comma,n}
Create Date: ${create_date}
"""
import sqlfile

revision = "${up_revision}"
down_revision = ${'None' if down_revision is None else '"%s"' % down_revision}
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Rename to the real file and pin its hash: python -c "from pathlib import Path; import sys; sys.path.insert(0, 'migrations'); import sqlfile; print(sqlfile.sha256(Path('migrations/sql/NNNN_name.sql')))"
    sqlfile.run("NNNN_name.sql", "0000000000000000000000000000000000000000000000000000000000000000")


def downgrade() -> None:
    raise NotImplementedError("forward-only; restore a Neon branch")
