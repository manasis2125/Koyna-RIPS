# Pending revisions

SQL that is written and tested but has no revision number yet. Alembic does not read this folder.

`admin_access.sql` is agreed as revision **0011**. Two other branches both use 0009 (one becomes 0010), and the
migration tests refuse a gap in the numbers. After both are on `main`:

1. Move the file to `migrations/sql/0011_admin_access.sql`.
2. Add `migrations/versions/0011_admin_access.py` like the others, with `down_revision = "0010"` and the file's
   hash: `python -c "import sqlfile; print(sqlfile.sha256('sql/0011_admin_access.sql'))"` (run in `migrations/`).
   `sqlfile` imports Alembic, so use the environment from `packages/db/requirements.txt`.
3. Set `HEAD = "0011"` in `packages/db/tests/test_schema.py`.
4. Change the path in `apps/api/test/admin-db.ts`.
