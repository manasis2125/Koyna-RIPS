import type { Metadata } from "next";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "API",
  description: "Public read-only endpoints for reservoir curves and water-balance inflow.",
};

const BASE = SITE.apiBaseUrl || "https://<worker-host>";

const ENDPOINTS = [
  {
    method: "GET",
    path: "/api/health",
    description: "Liveness probe.",
    example: `curl ${BASE}/api/health`,
    response: `{ "status": "ok" }`,
  },
  {
    method: "GET",
    path: "/api/metrics",
    description: "Prometheus scrape: data age, last ingest, last forecast run.",
    example: `curl ${BASE}/api/metrics`,
    response: `# TYPE koyna_data_age_seconds gauge
koyna_data_age_seconds{dataset="reservoir_daily"} 1209600`,
  },
  {
    method: "GET",
    path: "/api/openapi.json",
    description:
      "OpenAPI 3.1 document for every endpoint on this page, generated from the same schemas the Worker validates with.",
    example: `curl ${BASE}/api/openapi.json`,
    response: `{ "openapi": "3.1.0", "info": { "title": "Koyna RIFS API", "version": "…" }, "paths": { … } }`,
  },
  {
    method: "GET",
    path: "/api/reservoir/eac",
    description: "Curve metadata: elevation range, row count, maximum mass-balance deviation.",
    example: `curl ${BASE}/api/reservoir/eac`,
    response: `{ "rangeM": [622.55, 659.4], "rows": 738, "consistentMaxDeviationMcm": 18.32 }`,
  },
  {
    method: "GET",
    path: "/api/reservoir/eac/lookup?level=655.2",
    description: "Official and mass-consistent capacity and area at a level. Pass exactly one of level or capacity.",
    example: `curl "${BASE}/api/reservoir/eac/lookup?level=655.2"`,
    response: `{
  "levelM": 655.2,
  "official": { "capacityMcm": 2333.649, "capacityTmc": 82.41, "areaKm2": 100.19 },
  "consistent": { "capacityMcm": 2496.528, "areaKm2": 98.35 }
}`,
  },
  {
    method: "POST",
    path: "/api/reservoir/backcalc",
    description: "Water-balance inflow from a level and release series. At least two observations.",
    example: `curl -X POST "${BASE}/api/reservoir/backcalc" \\
  -H "content-type: application/json" \\
  -d '{"observations":[{"time":"2026-07-01T08:00:00+05:30","levelM":650.1,"outflowCumecs":120}]}'`,
    response: `{ "results": [ { "time": "...", "inflowCumecs": 431.2, "flags": [] } ] }`,
  },
] as const;

export default function ApiPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Public API</h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        Read-only JSON over HTTPS. No key is required. Endpoints return the same numbers the site shows, with the same
        provenance rules: measured, derived and forecast are never merged into one field. A machine-readable{" "}
        <span className="font-mono text-[13px]">OpenAPI 3.1</span> document is at{" "}
        <span className="font-mono text-[13px]">/api/openapi.json</span>.
      </p>
      </div>

      <Banner variant="info" title="Status">
        The Worker API is built and tested, but it is not deployed at a public host yet. The base URL below is a
        placeholder until the first deploy. Rate limits are not enforced; please cache and be considerate.
      </Banner>

      <div className="mt-6 space-y-4">
        {ENDPOINTS.map((e) => (
          <Card key={e.path} padded={false}>
            <div className="border-b border-line px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="border border-brand/40 bg-brand-soft px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-brand">
                  {e.method}
                </span>
                <code className="font-mono text-[12.5px] text-ink">{e.path}</code>
              </div>
              <p className="mt-1.5 text-[12.5px] text-ink-2">{e.description}</p>
            </div>
            <div className="grid gap-0 md:grid-cols-2">
              <div className="border-b border-line p-4 md:border-r md:border-b-0">
                <p className="mb-2 text-[10.5px] tracking-[0.08em] text-ink-3 uppercase">Request</p>
                <pre className="overflow-x-auto border border-line bg-surface-2 p-3 font-mono text-[11.5px] leading-5 text-ink-2">
                  <code>{e.example}</code>
                </pre>
              </div>
              <div className="p-4">
                <p className="mb-2 text-[10.5px] tracking-[0.08em] text-ink-3 uppercase">Response</p>
                <pre className="overflow-x-auto border border-line bg-surface-2 p-3 font-mono text-[11.5px] leading-5 text-ink-2">
                  <code>{e.response}</code>
                </pre>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Errors" subtitle="Consistent shape">
          <p className="text-[13px] leading-5 text-ink-2">
            Validation failures return <span className="font-mono">400</span> with an issue list; out-of-range values
            return <span className="font-mono">422</span> with a message. Unknown routes return{" "}
            <span className="font-mono">404</span>.
          </p>
          <pre className="mt-3 overflow-x-auto border border-line bg-surface-2 p-3 font-mono text-[11.5px] leading-5 text-ink-2">
            <code>{`{ "error": "level 700 is outside the curve range" }`}</code>
          </pre>
        </Card>
        <Card title="Downloads and citation" subtitle="Available on observatory charts">
          <p className="text-[13px] leading-5 text-ink-2">
            Every hydrograph, hindcast verification table, rainfall comparison, and 19-unit watershed table includes
            inline CSV and JSON exports with provenance metadata. Cite as:{" "}
            <span className="font-medium text-ink">Koyna RIFS (2026). Koyna Reservoir Intelligence &amp; Forecasting
            System.</span>
          </p>
        </Card>
      </div>
    </div>
  );
}
