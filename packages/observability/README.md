# @koyna/observability

Two small, dependency-free pieces shared by the Worker, the web app and the ingest scripts:

- `renderPrometheus(metrics)` — Prometheus text exposition 0.0.4. Deterministic ordering, strict name and
  label validation, counter names must end in `_total`.
- `buildKoynaMetrics(snapshot)` — the project's metric set. Every value is a **gauge derived from state**
  (freshness, last success, last run), never an in-process counter, because a Cloudflare Worker isolate's
  memory is not stable enough to count anything.
- `classifyFreshness(ageSeconds)` — one definition of fresh / stale / critical, used by the `/metrics`
  endpoint, the alert rules and the UI freshness pill so they can never disagree.

Why not `prom-client`: it depends on Node process metrics that do not exist on workerd, and it pulls in
more code than the ~150 lines here. Why not OpenTelemetry: traces are not the problem this project has;
knowing that yesterday's CWC ingest silently failed is.

Scrape contract: `GET /api/metrics` on the Worker, `text/plain; version=0.0.4`. See
`docs/OBSERVABILITY.md` for the Grafana Cloud scrape job and alert rules.
