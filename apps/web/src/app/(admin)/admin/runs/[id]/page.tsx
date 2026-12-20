import { DataTable, LoadError, PageTitle, RunStatus } from "@/components/admin/parts";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { duration, jsonText, PLAN_LABELS, quantileName } from "@/lib/admin/copy";
import { one } from "@/lib/admin/query";
import type { RunDetail } from "@/lib/admin/types";
import { DECIMALS, formatDay, formatIst, num } from "@/lib/format";
import { DISCLAIMER_TEXT, DISCLAIMER_URL } from "@/lib/site";

export default async function ForecastRunPage({ params }: { params: Promise<{ id: string }> }) {
  const id = encodeURIComponent(one((await params).id));
  const r = await adminGet<RunDetail>(`/runs/forecast/${id}`);
  if (r.state === "error") return <LoadError error={r.error} />;
  const { run, inflow, level, rain, steps } = r.data;
  return (
    <>
      <PageTitle title={`Forecast run ${run.id}`} asOf={r.meta.generated_at}>
        {run.model}, weather run {formatIst(run.model_run_utc)}, written {formatIst(run.issued_at)}, version {run.pipeline_version}.{" "}
        <RunStatus status={run.status} />
      </PageTitle>
      <Banner variant="warn">{DISCLAIMER_TEXT} <a className="underline" href={DISCLAIMER_URL}>CWC flood forecasts</a></Banner>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="rounded-2xl" title="Inflow" subtitle="Main is the single forecast; p-values are the band around it." padded={false}>
          <DataTable
            empty="This run has no inflow."
            columns={[{ head: "CWC day" }, { head: "Line" }, { head: "Inflow, m³/s", label: "forecast", right: true }]}
            rows={inflow.map((x, i) => ({ key: String(i), cells: [formatDay(x.cwc_day), quantileName(x.quantile_pct), num(x.value_cumecs, DECIMALS.flow)] }))}
          />
        </Card>
        <Card className="rounded-2xl" title="Rain" padded={false}>
          <DataTable
            empty="This run has no rain."
            columns={[{ head: "CWC day" }, { head: "Area" }, { head: "Line" }, { head: "Rain, mm", label: "forecast", right: true }]}
            rows={rain.map((x, i) => ({ key: String(i), cells: [formatDay(x.cwc_day), x.subbasin, quantileName(x.quantile_pct), num(x.value_mm, DECIMALS.flow)] }))}
          />
        </Card>
      </div>
      <Card className="rounded-2xl" title="Level" subtitle="What-if levels with every spillway gate closed, not what the operator will do." padded={false}>
        <DataTable
          empty="This run has no levels."
          columns={[{ head: "CWC day" }, { head: "Scenario" }, { head: "Line" }, { head: "Level, m", label: "forecast", right: true },
            { head: "Storage, MCM", label: "forecast", right: true }, { head: "Flags" }]}
          rows={level.map((x, i) => ({
            key: String(i),
            cells: [formatDay(x.cwc_day), PLAN_LABELS[x.release_plan] ?? x.release_plan, quantileName(x.quantile_pct),
              num(x.level_m, DECIMALS.level), num(x.storage_mcm, DECIMALS.storage), (x.flags ?? []).join(", ")],
          }))}
        />
      </Card>
      <Card className="rounded-2xl" title="Steps" subtitle="What the run did, with its intermediate results." padded={false}>
        <DataTable
          empty="No steps were recorded for this run."
          columns={[{ head: "Step" }, { head: "State" }, { head: "Took", right: true }, { head: "Result" }]}
          rows={steps.map((s) => ({ key: String(s.id), cells: [s.step, <RunStatus key="s" status={s.status} />, duration(s.started_at, s.finished_at), <span key="d" className="break-all">{s.error ?? jsonText(s.detail)}</span>] }))}
        />
      </Card>
      <Card className="rounded-2xl" title="Run inputs" subtitle="Recorded by the pipeline. The hhs and fol values are measured by CWC." padded={false}>
        <DataTable
          empty="No inputs were recorded."
          columns={[{ head: "Name" }, { head: "Value" }]}
          rows={Object.entries(run.inputs ?? {}).map(([k, v]) => ({
            key: k, cells: [<code key="k">{k}</code>, <span key="v" className="break-all">{jsonText(v)}</span>],
          }))}
        />
      </Card>
    </>
  );
}
