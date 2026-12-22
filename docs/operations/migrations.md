# Database migrations

Neon Postgres is changed only by Alembic revisions in `packages/db/migrations` that run pinned raw SQL
(`migrations/sql/NNNN_*.sql`, SHA-256 in the revision, one transaction each, advisory lock). There are no downgrades:
a rollback means restoring a Neon branch. Production is at revision **0010**.

1. **Branch.** Create a throwaway Neon branch from `production` and export its direct URL as `TEST_DATABASE_URL` in
   your shell (never in a file or log).
2. **Migrate and test.** `python packages/db/tests/test_schema.py` applies `alembic upgrade head -x test=1` to the
   branch and checks roles, views, append-only behaviour and failed-revision atomicity.
   `python packages/db/tests/test_migrations.py` needs no database.
3. **Review SQL.** `npm run db:migrate:sql` prints the SQL of all revisions without connecting.
4. **Production.** `npm run db:migrate`, then `npm run db:check`. Delete the test branch.

A change is always a new revision; never edit an applied `.sql`. Write `sql/NNNN_name.sql`, pin its hash with
`sqlfile.sha256`, and add `versions/NNNN_name.py` with `down_revision` set to the previous id. The pending CEA tables
take the next free number after 0010.
