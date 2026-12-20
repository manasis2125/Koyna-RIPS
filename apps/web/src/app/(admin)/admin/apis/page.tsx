import { HoursChart, NeedleDial } from "@/components/admin/dials";
import { LiveToggle } from "@/components/admin/live";
import { DataTable, LoadError, PageTitle, Panel } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { adminGet } from "@/lib/admin/api";
import { HEALTH_TIMEOUT_MS, LAST_DAY } from "@/lib/admin/copy";
import { LIMITS } from "@/lib/admin/tone";
import type { ApiStats, HealthCheck } from "@/lib/admin/types";
import { formatIst, num } from "@/lib/format";
import { SITE } from "@/lib/site";
import { Suspense } from "react";

/** Runs the checks now; it can take some seconds, so the rest of the page does not wait for it. */
async function Health() {
  const r = await adminGet<HealthCheck[]>("/health", HEALTH_TIMEOUT_MS);
  if (r.state === "error") return <LoadError error={r.error} />;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {r.data.map((c) => (
        <li key={c.name} className="rounded-2xl border bg-card p-4">
          <div className="flex items-start justify-between gap-2"><p className="min-w-0 break-words text-sm font-medium">{c.kind === "own" ? <code>{c.name}</code> : c.name}</p><Badge variant={c.ok ? "ok" : "destructive"}>{c.ok ? "up" : "down"}</Badge></div>
          <p className="text-xs text-muted-foreground">{c.what}</p>
          <div className="mx-auto mt-2 max-w-36"><NeedleDial value={c.ms} {...LIMITS.answerMs} label={`${c.name} answered in ${c.ms} ms`} /></div>
          <p className="text-center text-sm tabular-nums">{num(c.ms)} ms{c.status === null ? null : `, HTTP ${c.status}`}</p>
          {c.note ? <p className="text-xs text-destructive">{c.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}

export default async function ApisPage() {
  const r = await adminGet<ApiStats>("/apis");
  if (r.state === "error") return <LoadError error={r.error} />;
  return (
    <>
      <PageTitle title="APIs">Each check below was made when this page loaded. To try an endpoint by hand, use the <a className="underline" href={`${SITE.url}/api`}>API page</a>.</PageTitle>
      <Suspense fallback={<p role="status" className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">Checking every endpoint…</p>}><Health /></Suspense>
      <Panel title="Traffic" sub={`${LAST_DAY}, per hour. Red marks server errors.`}><HoursChart hours={r.data.hours} label="API requests per hour" /></Panel>
      <Panel title="Endpoints used" sub={`${LAST_DAY}. Refused means a wrong request or no access.`}>
        <DataTable empty="No request has been counted yet."
          columns={[{ head: "Endpoint" }, { head: "Requests", right: true }, { head: "Refused", right: true }, { head: "Errors", right: true }, { head: "Mean", right: true }, { head: "Slowest", right: true }, { head: "Last used" }]}
          rows={r.data.routes.map((x) => ({ key: `${x.method} ${x.route}`, cells: [<code key="r">{x.method} {x.route}</code>, num(x.requests), num(x.refused), x.errors > 0 ? <b key="e" className="text-destructive">{num(x.errors)}</b> : num(0), `${num(x.avg_ms)} ms`, `${num(x.max_ms)} ms`, formatIst(x.last_seen)] }))} />
      </Panel>
    </>
  );
}
