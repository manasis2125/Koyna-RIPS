# Ingest and backfill

## Hourly ingest

The Worker's cron (`20 * * * *`) asks the relay `koyna-cwc-relay` (Vercel, Mumbai) for the last 10 days of Koyna's
codes and inserts only rows that changed into `obs.reading`; then it recomputes the derived inflow wb-1.0 into
`der.inflow`. Each run is recorded in `ops.ingest_run` with its counts and status.

- **Relay not configured** (no URL or secret): the run is stored as `failed` with that reason.
- **CWC down or blocking the region:** runs show as failed; nothing is invented, the site shows the age of the data.
- Admins can start an ingest from the admin site; parameters are read only.

## One-time backfill

```bash
npm run backfill:ffs          # from your computer, needs the ingest database URL in .env.local
```

The backfill uses the same insert-if-changed rule, so running it twice changes nothing.

## Relay

The relay is closed without the shared secret `CWC_RELAY_SECRET` (set on the Vercel project and as a Worker secret,
never committed). Deploy: `npm run build -w @koyna/relay`, then `vercel deploy --prebuilt --prod` in `apps/relay`, and
check that the production URL equals `CWC_RELAY_URL` in `apps/api/wrangler.toml`.
