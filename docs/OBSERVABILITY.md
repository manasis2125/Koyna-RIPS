# Observability

> Last updated: 2026-12-06

The platform's public promise is that a number is either current or clearly marked as not current.
Observability exists to keep that promise: detect a silently dead ingest, a failed forecast cycle, or a
stale public figure **before** a journalist quotes it.

We deliberately do not run a monitoring server. Everything below fits the no-VM constraint
(AGENTS.md rule 6).

## 1. What is exposed

`GET /api/metrics` on the Cloudflare Worker, in Prometheus text exposition format 0.0.4.

| Metric | Type | Meaning |
|---|---|---|
| `koyna_build_info{version,commit}` | gauge | build identity, always 1 |
| `koyna_data_age_seconds{dataset}` | gauge | age of the newest observation |
| `koyna_data_last_observation_timestamp_seconds{dataset}` | gauge | unix time of that observation |
| `koyna_ingest_last_success_timestamp_seconds{source}` | gauge | last successful ingest |
| `koyna_ingest_last_failure_timestamp_seconds{source}` | gauge | last failed ingest (absent if none) |
| `koyna_forecast_last_run_timestamp_seconds{model}` | gauge | last forecast run |
| `koyna_forecast_last_run_ok{model}` | gauge | 1 success, 0 failure |
| `koyna_metrics_snapshot_error` | gauge | 1 when the database snapshot failed for this scrape |

Every value is a **gauge derived from state**, never an in-process counter. A Worker isolate's memory is
not stable, so a counter would reset at random and produce meaningless graphs.

The endpoint exposes freshness and run status only: no reservoir values, no connection strings, no
`clientIpAddress` (AGENTS.md rule 9). It is public because it reveals nothing the public pages do not.

## 2. Scrape

Grafana Cloud free tier (no VM, no card):

1. Create a stack, then **Connections → Add → Prometheus / scrape job**.
2. Target: `https://<worker-host>/api/metrics`, scrape interval `60s`.
3. Nothing to authenticate: the endpoint is public and read-only.

Local check:

```bash
curl -s http://localhost:8787/api/metrics
```

## 3. Alerts

Rules live in [`deploy/observability/koyna.rules.yml`](../deploy/observability/koyna.rules.yml).

| Alert | Condition | Why it matters |
|---|---|---|
| `KoynaDataStale` | age > 36 h for 30 m | one missed daily cycle |
| `KoynaDataCritical` | age > 72 h for 15 m | two missed cycles; public page is no longer current |
| `KoynaIngestFailing` | last failure newer than last success | the job runs but writes nothing |
| `KoynaForecastFailed` | `last_run_ok == 0` | a published cycle would be wrong |
| `KoynaForecastMissing` | no run for 6 h | scheduler is dead |
| `KoynaMetricsSnapshotFailing` | `snapshot_error == 1` | the scrape is blind |

Thresholds are the same constants used by the UI (`@koyna/observability` → `classifyFreshness`), so the
amber banner on the site and the page cannot disagree.

## 4. Deliberately not used

| Tool | Why not |
|---|---|
| OpenTelemetry / Jaeger | We do not have a latency or fan-out problem; we have a "did the 08:00 ingest land" problem. Traces would add a collector and a backend for no answer. |
| Loki / log shipping | Worker logs are short-lived and mostly operational. `wrangler tail` plus `ops.ingest_run` rows cover it. Revisit if the pipeline grows. |
| Prometheus server | Needs a VM or container. Grafana Cloud scrapes the same endpoint for free. |
| Sentry | Useful, but a second vendor account. Revisit once the web app is public; structured errors plus the freshness alert cover the current risk. |
| dbt / Airflow / Prefect | The pipeline is a handful of cron jobs. The database already records runs; an orchestrator would be more moving parts than work. |
| DVC | Raw data is git-ignored by rule and lives in object storage. Study folders already version method and results. |

## 5. Relation to the rest of the system

- `packages/observability` — encoder, metric set, freshness thresholds. Unit-tested, no dependencies.
- `apps/edge` — `/api/metrics`, with an injectable snapshot provider so the route is testable without a DB.
- `apps/web` — the same `classifyFreshness` drives the freshness pill and the stale-data banner.
- `ops.ingest_run` / `ops.audit` (Phase B) — the source of the snapshot once migrations land.

When the schema exists, the Worker's snapshot provider becomes three queries against `ops.*` and the
metric names do not change.
