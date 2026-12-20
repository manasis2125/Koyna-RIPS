import { DataTable, LoadError, PageTitle, type DataLabel } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { ACCURACY_WINDOWS, CALIBRATION_STAGE_NOTE, DEFAULT_WINDOW, NSE_3DAY_HEADING, SCORE_DIGITS as D, STAGE_NOTE } from "@/lib/admin/copy";
import { wholeNumber } from "@/lib/admin/query";
import type { Accuracy, AccuracyData, LeadAccuracy } from "@/lib/admin/types";
import { cn } from "@/lib/cn";
import { formatDay, num } from "@/lib/format";
import Link from "next/link";
import type { ReactNode } from "react";

function LeadTable({ rows, pick, digits, unit, stage }: {
  rows: LeadAccuracy[]; pick: (r: LeadAccuracy) => Accuracy; digits: number; unit: string; stage?: boolean;
}) {
  const cols = [{ head: "Lead day" }, { head: "Days compared", right: true }, { head: `RMSE, ${unit}`, right: true },
    { head: `MAE, ${unit}`, right: true }, { head: `Bias, ${unit}`, right: true }, { head: "NSE", right: true }];
  return (
    <DataTable
      empty="No scores."
      columns={stage ? cols : [...cols, { head: "KGE", right: true }, { head: "PBIAS, %", right: true }]}
      rows={rows.map((r) => {
        const a = pick(r);
        const cells = [r.lead_day, num(a.n), num(a.rmse, digits), num(a.mae, digits), num(a.bias, digits), num(a.nse, D.efficiency)];
        return { key: String(r.lead_day), cells: stage ? cells : [...cells, num(a.kge, D.efficiency), num(a.pbias_pct, D.pct)] };
      })}
    />
  );
}

function Against({ label, children }: { label: DataLabel; children: ReactNode }) {
  // In the card body, not its subtitle: that is a <p>, which cannot hold the badges.
  return (
    <div className="border-b px-5 py-2.5 text-xs text-muted-foreground">
      <Badge variant="forecast">forecast</Badge> against <Badge variant={label}>{label}</Badge> {children}
    </div>
  );
}

export default async function AccuracyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = wholeNumber((await searchParams).days, DEFAULT_WINDOW);
  const r = await adminGet<AccuracyData>(`/accuracy?days=${days}`);
  if (r.state === "error") return <LoadError error={r.error} />;
  const { by_lead, calibration } = r.data;
  const { first_day, last_day, pipeline_versions, min_efficiency_n } = r.meta;
  return (
    <>
      <PageTitle title="Accuracy" asOf={r.meta.generated_at}>
        {first_day && last_day
          ? `Live forecasts for ${formatDay(first_day)} to ${formatDay(last_day)}, version ${(pipeline_versions ?? []).join(", ")}. `
          : "No live forecast in this period has an observed day to compare with yet. "}
        Lead day 0 is the first CWC day after the weather run. NSE and KGE need at least {min_efficiency_n} days.
      </PageTitle>
      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {ACCURACY_WINDOWS.map((w) => (
          <Link
            key={w.days} href={`/admin/accuracy?days=${w.days}`} aria-current={w.days === days ? "true" : undefined}
            className={cn("rounded-md border px-3 py-1 text-sm", w.days === days ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
          >
            {w.label}
          </Link>
        ))}
      </nav>
      <Card title="Stage (reservoir level)" padded={false}>
        <Against label="measured">CWC HHS. {STAGE_NOTE}</Against>
        <LeadTable rows={by_lead} pick={(x) => x.level} digits={D.level} unit="m" stage />
      </Card>
      <Card title="Inflow against CWC" padded={false}>
        <Against label="measured">CWC FIN</Against>
        <LeadTable rows={by_lead} pick={(x) => x.inflow_fin} digits={D.flow} unit="m³/s" />
      </Card>
      <Card title="Inflow against our water balance" padded={false}>
        <Against label="derived">back-calculated inflow; days with a time gap are left out</Against>
        <LeadTable rows={by_lead} pick={(x) => x.inflow_derived} digits={D.flow} unit="m³/s" />
      </Card>
      <Card
        title="Model calibration" padded={false}
        subtitle={`${calibration.model}. ${calibration.forcing}. ${calibration.season} days, past weather, not forecasts. ${CALIBRATION_STAGE_NOTE}`}
      >
        <DataTable
          empty="No calibration scores."
          columns={[{ head: "Period" }, { head: "Compared with" }, { head: "Days", right: true }, { head: "RMSE, m³/s", right: true },
            { head: "MAE, m³/s", right: true }, { head: "KGE", right: true }, { head: "NSE", right: true }, { head: NSE_3DAY_HEADING, right: true },
            { head: "r", right: true }, { head: "PBIAS, %", right: true }]}
          rows={calibration.scores.map((s) => ({
            key: `${s.period}-${s.observation_label}`,
            cells: [`${s.period === "calibration" ? "Calibration" : "Validation"} ${s.years.join("–")}`,
              <span key="o"><Badge variant={s.observation_label}>{s.observation_label}</Badge> {s.observation}</span>,
              num(s.n), num(s.rmse_cumecs, D.flow), num(s.mae_cumecs, D.flow), num(s.kge, D.efficiency), num(s.nse, D.efficiency),
              num(s.nse_3day, D.efficiency), num(s.r, D.efficiency), num(s.pbias_pct, D.pct)],
          }))}
        />
        <p className="border-t px-5 py-3 text-xs text-muted-foreground">Scored {formatDay(calibration.generated)} with <code>{calibration.method}</code></p>
      </Card>
    </>
  );
}
