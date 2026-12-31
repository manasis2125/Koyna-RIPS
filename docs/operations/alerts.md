# Alerts

The health check (`scripts/health-check.ts`, run by `.github/workflows/health.yml`) reads the public API. While something
is wrong it keeps one open GitHub issue with the label `alert`, assigned to the repository owner, and GitHub mails the
assignee. It comments when the set of problems changes and closes the issue when everything is fine again.

It runs at 03:20, 09:20, 13:20 and 21:20 UTC (08:50, 14:50, 18:50 and 02:50 IST), started by the Worker's hourly job
(`apps/api/src/cron.ts`). GitHub's own schedule (03:50 and 13:50 UTC, often hours late) is the backup for the day the
Worker or its GitHub token stops.

| Problem | When | Look at first |
|---|---|---|
| `api_down` | No answer after three tries | Cloudflare dashboard, Worker `koyna-rifs-edge`; then Neon |
| `level_old` | Newest CWC lake level older than 50 hours | CWC FFS itself. If CWC has newer levels, see [Ingest and backfill](ingest.md) |
| `fetch_stopped` | No good hourly fetch for 3 hours | `GET /api/v1/status`, then the relay on Vercel |
| `no_forecast` | Today's forecast is missing after 09:00 UTC | The Forecast workflow in the Actions tab, then the [Forecast live gate](forecast-live-gate.md) |
| `no_range` | Today's forecast has no p10 to p90 range after 13:00 UTC | The "Ensemble range" step of that day's forecast run |

A missing range cannot be made once a newer ensemble is out, so that alert stays open until the next day's forecast.
Missing data stays missing: the health check reports it and never fills it.

## Getting the mails

- GitHub mails the assignee when Settings, Notifications, "Participating, @mentions and custom" includes email.
- To test it, open the Actions tab, "Health check", "Run workflow" and tick "Open a test alert". The next check closes it.

## Limits

- When Cloudflare and GitHub both stop, no alert comes.
- GitHub disables schedules in a public repository after 60 days without activity. The Worker cannot start a disabled
  workflow.
- The issue is public. It holds only the state of the public API, never a secret or a log.
- Do not remove the label `alert` or the hidden last line of an open alert: the check finds its issue by them.
