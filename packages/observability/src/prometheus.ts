/**
 * Minimal Prometheus text-format encoder (exposition format 0.0.4).
 *
 * Why hand-written instead of `prom-client`: the Worker runs on workerd, where Node's `perf_hooks` and
 * process metrics do not exist. All we need is to render a handful of gauges that are derived from the
 * database, so the encoder is ~60 lines and fully unit-tested. Counters are intentionally restricted to
 * `_total` names — the Prometheus convention — so a misnamed metric fails at build/test time, not silently
 * in Grafana.
 */

export type MetricType = "gauge" | "counter";

export interface Sample {
  /** Label name → value. Rendered in sorted order so output is deterministic. */
  labels?: Record<string, string>;
  value: number;
}

export interface Metric {
  name: string;
  type: MetricType;
  /** One line, no trailing newline. Rendered as `# HELP`. */
  help: string;
  samples: readonly Sample[];
}

const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const COUNTER_SUFFIX = /_total$/;

/** Escape a label value per the exposition format: backslash, double quote, line feed. */
function escapeLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

/** HELP text may contain any UTF-8 except line feeds and backslashes, which must be escaped. */
function escapeHelp(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n");
}

function renderValue(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`metric value must be finite, got ${value}`);
  return Object.is(value, -0) ? "0" : String(value);
}

function renderLabels(labels: Record<string, string> | undefined): string {
  if (!labels) return "";
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return "";
  const parts = keys.map((k) => {
    if (!LABEL.test(k)) throw new Error(`invalid label name: ${k}`);
    return `${k}="${escapeLabel(labels[k]!)}"`;
  });
  return `{${parts.join(",")}}`;
}

/**
 * Render metrics in the Prometheus text exposition format. Output is deterministic: metrics sorted by
 * name, samples sorted by their rendered label set, so tests and diffs are stable.
 */
export function renderPrometheus(metrics: readonly Metric[]): string {
  const seen = new Set<string>();
  const sorted = [...metrics].sort((a, b) => a.name.localeCompare(b.name));
  const lines: string[] = [];

  for (const metric of sorted) {
    if (!NAME.test(metric.name)) throw new Error(`invalid metric name: ${metric.name}`);
    if (seen.has(metric.name)) throw new Error(`duplicate metric name: ${metric.name}`);
    seen.add(metric.name);
    if (metric.help.length === 0) {
      throw new Error(`metric ${metric.name}: help must not be empty`);
    }
    if (metric.type === "counter" && !COUNTER_SUFFIX.test(metric.name)) {
      throw new Error(`counter ${metric.name} must end with _total`);
    }

    lines.push(`# HELP ${metric.name} ${escapeHelp(metric.help)}`);
    lines.push(`# TYPE ${metric.name} ${metric.type}`);

    const rows = metric.samples
      .map((s) => ({ labels: renderLabels(s.labels), value: renderValue(s.value) }))
      .sort((a, b) => a.labels.localeCompare(b.labels));
    for (const row of rows) lines.push(`${metric.name}${row.labels} ${row.value}`);
  }

  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** Content type required by Prometheus scrapers. */
export const PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";
