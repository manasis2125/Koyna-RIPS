/**
 * The Koyna metric set: the small, honest list of numbers worth scraping.
 *
 * Everything here is a *gauge derived from state*, never an in-process counter. That matters on
 * Cloudflare Workers: each isolate has its own memory, so a counter would reset unpredictably and
 * Grafana would show nonsense. Freshness, last success and last run status are read from the database
 * (or omitted), so they are correct no matter which isolate answers the scrape.
 */
import type { Metric, Sample } from "./prometheus.js";

export interface DatasetSnapshot {
  /** Stable dataset id, e.g. "reservoir_daily". */
  name: string;
  /** ISO timestamp of the newest observation, or null when nothing has been ingested. */
  lastObservation: string | null;
}

export interface IngestSnapshot {
  /** Source id, e.g. "cwc_ffs". */
  source: string;
  lastSuccess: string | null;
  lastFailure: string | null;
}

export interface ForecastSnapshot {
  /** Model id, e.g. "gr4j-lumped". */
  model: string;
  lastRun: string | null;
  /** null when no run has been recorded yet. */
  ok: boolean | null;
}

export interface KoynaSnapshot {
  build: { version: string; commit?: string };
  now: Date;
  datasets?: readonly DatasetSnapshot[];
  ingests?: readonly IngestSnapshot[];
  forecasts?: readonly ForecastSnapshot[];
}

const seconds = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t / 1000;
};

/** Drop metrics with no samples: an empty HELP/TYPE block is noise in a scrape. */
function compact(metrics: Metric[]): Metric[] {
  return metrics.filter((m) => m.samples.length > 0);
}

export function buildKoynaMetrics(snapshot: KoynaSnapshot): Metric[] {
  const { build, now } = snapshot;
  const nowSeconds = now.getTime() / 1000;

  const age: Sample[] = [];
  const lastObservation: Sample[] = [];
  for (const dataset of snapshot.datasets ?? []) {
    const t = seconds(dataset.lastObservation);
    if (t === null) continue;
    lastObservation.push({ labels: { dataset: dataset.name }, value: t });
    age.push({ labels: { dataset: dataset.name }, value: Math.max(0, nowSeconds - t) });
  }

  const ingestSuccess: Sample[] = [];
  const ingestFailure: Sample[] = [];
  for (const ingest of snapshot.ingests ?? []) {
    const ok = seconds(ingest.lastSuccess);
    if (ok !== null) ingestSuccess.push({ labels: { source: ingest.source }, value: ok });
    const bad = seconds(ingest.lastFailure);
    if (bad !== null) ingestFailure.push({ labels: { source: ingest.source }, value: bad });
  }

  const forecastRun: Sample[] = [];
  const forecastOk: Sample[] = [];
  for (const forecast of snapshot.forecasts ?? []) {
    const t = seconds(forecast.lastRun);
    if (t === null) continue;
    forecastRun.push({ labels: { model: forecast.model }, value: t });
    if (forecast.ok !== null) forecastOk.push({ labels: { model: forecast.model }, value: forecast.ok ? 1 : 0 });
  }

  return compact([
    {
      name: "koyna_build_info",
      type: "gauge",
      help: "Build identity of the running API. Always 1.",
      samples: [{ labels: { version: build.version, commit: build.commit ?? "unknown" }, value: 1 }],
    },
    {
      name: "koyna_data_age_seconds",
      type: "gauge",
      help: "Age of the newest observation in a dataset. Alert when this exceeds two daily cycles.",
      samples: age,
    },
    {
      name: "koyna_data_last_observation_timestamp_seconds",
      type: "gauge",
      help: "Unix timestamp of the newest observation in a dataset.",
      samples: lastObservation,
    },
    {
      name: "koyna_ingest_last_success_timestamp_seconds",
      type: "gauge",
      help: "Unix timestamp of the last successful ingest run per source.",
      samples: ingestSuccess,
    },
    {
      name: "koyna_ingest_last_failure_timestamp_seconds",
      type: "gauge",
      help: "Unix timestamp of the last failed ingest run per source.",
      samples: ingestFailure,
    },
    {
      name: "koyna_forecast_last_run_timestamp_seconds",
      type: "gauge",
      help: "Unix timestamp of the last forecast run per model.",
      samples: forecastRun,
    },
    {
      name: "koyna_forecast_last_run_ok",
      type: "gauge",
      help: "1 when the last forecast run for a model succeeded, 0 when it failed.",
      samples: forecastOk,
    },
  ]);
}
