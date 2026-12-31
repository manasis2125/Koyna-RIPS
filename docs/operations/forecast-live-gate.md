# Forecast live gate

The daily forecast runs in GitHub Actions (`.github/workflows/forecast.yml`) and writes to Neon as the forecast role.

1. **Deploy order.** The FFS ingest must be running, so that `api.reservoir_daily` has rows up to yesterday. Without
   them the run fails `no_cwc_level`.
2. **Run window.** The workflow fires at 04:30, 08:30, 10:30, 12:30 and 14:30 UTC. The runner always uses the 00 UTC run, which
   appears between about 06:30 and 07:50 UTC. When Open-Meteo already serves a newer run, the runner asks for the 00 UTC run by name
   (Single Runs API), so a late trigger or a manual dispatch works until about 06:00 UTC the next morning. After that
   the day is lost (`stale_model_run`) and `/api/v1/forecast/latest` reports `stale: true` until the next good run.
   The ensemble range has no such request: a late day has no range.
   **On-time start.** GitHub starts its own schedule 5 to 11 hours late (December 2026), so the Worker's hourly job asks
   GitHub to start the workflow at 08:20, 11:20 and 12:20 UTC (`apps/api/src/cron.ts`). It needs the Worker secret
   `GITHUB_DISPATCH_TOKEN` ([Admin setup](../ADMIN_SETUP.md), "Let the admin area start runs"). Without it, or when GitHub
   refuses, GitHub's schedule is the backup. The Worker log says `forecast start started`, `not_connected` or an error.
   Live since 2026-12-31: the first start, at 08:20 UTC, had the day's forecast ready by 08:23 UTC.
3. **Cold start.** A first run needs at least 180 contiguous complete archive days (else `archive_short`).
4. **Dormant schedules.** GitHub disables scheduled workflows in a public repository after 60 days without activity.
   Watch for GitHub's email and re-enable the workflow in the Actions tab, or push a commit. The Worker cannot start a disabled workflow.
5. **Verify.** `python packages/db/tests/test_schema.py` on a test branch, one dispatched run, then a second dispatch
   that must print `skipped`.

From the command line (needs `FORECAST_DATABASE_URL`):

```bash
cd models && python -m koyna_model.forecast_run [--force]
cd models && python -m koyna_model.forecast_ensemble
```
