# packages/db — Neon Postgres access

Database: **Neon** (Lakebase Postgres), project linked by `neon init` (`.neon`, git-ignored).
Connection strings live only in `.env.local` (git-ignored), written by `neon deploy` / `neon env pull`.

| Variable | Use |
|---|---|
| `DATABASE_URL` | pooled (`-pooler`) — app queries, serverless, GitHub Actions jobs |
| `DATABASE_URL_UNPOOLED` | direct — schema migrations, `pg_dump`, `LISTEN/NOTIFY` |

Driver: `node-postgres` (`pg`) — works on Vercel (Fluid compute), Neon Functions, and Cloudflare (via Hyperdrive).

```bash
npm run db:check     # connectivity + PostGIS availability; prints no secrets
```

Schema and migrations are managed as code (not yet created). PostGIS is required for sub-basin geometry;
enabling it is a schema change and goes through the first migration.
