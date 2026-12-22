# Forecast live gate

The daily forecast runs in GitHub Actions (`.github/workflows/forecast.yml`) and writes to Neon as the forecast role.

1. **Deploy order.** The FFS ingest must be running, so that `api.reservoir_daily` has rows up to yesterday. Without
   them the run fails `no_cwc_level`.
2. **Run window.** The workflow fires at 08:30, 10:30 and 12:30 UTC. The runner accepts Open-Meteo's latest run only
   when it is the 00 UTC run, which is the case from about 07:50 to about 13:50 UTC. A manual dispatch works only in
   that window; after it, that day is lost (`stale_model_run`) and `/api/v1/forecast/latest` reports `stale: true`
   until the next good run.
3. **Cold start.** A first run needs at least 180 contiguous complete archive days (else `archive_short`).
4. **Dormant schedules.** GitHub disables scheduled workflows in a public repository after 60 days without activity.
   Watch for GitHub's email and re-enable the workflow in the Actions tab, or push a commit.
5. **Verify.** `python packages/db/tests/test_schema.py` on a test branch, one dispatched run, then a second dispatch
   that must print `skipped`.

From the command line (needs `FORECAST_DATABASE_URL`):

```bash
cd models && python -m koyna_model.forecast_run [--force]
cd models && python -m koyna_model.forecast_ensemble
```
