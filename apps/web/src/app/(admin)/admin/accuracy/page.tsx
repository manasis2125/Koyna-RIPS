import { RingDial } from "@/components/admin/dials";
import { DataTable, LoadError, PageTitle, Panel, type DataLabel } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { ACCURACY_WINDOWS, CALIBRATION_STAGE_NOTE, DEFAULT_WINDOW, MATRIX_SCALE, NSE_3DAY_HEADING, SCORE_DIGITS as D, STAGE_NOTE } from "@/lib/admin/copy";
import { errorShade, LIMITS, limitTone } from "@/lib/admin/tone";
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

function Score({ value, name, note }: { value: number | null; name: string; note: string }) {
  return (
    <div className="text-center">
      <div className="mx-auto max-w-36"><RingDial value={value} max={1} decimals={D.efficiency} label={`${name} ${num(value, D.efficiency)}`} tone={limitTone(value, LIMITS.efficiency.warn, LIMITS.efficiency.bad, "high")} /></div>
      <p className="-mt-2 text-sm">{name}</p><p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function Matrix({ title, note, rows, digits, scale }: { title: string; note: string; rows: { day: string; v: (number | null)[]; mark?: boolean[] }[]; digits: number; scale: number }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{title}: no forecast day has been observed yet.</p>;
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-sm tabular-nums">
        <caption className="pb-2 text-left font-medium">{title} <span className="font-normal text-muted-foreground">{note}</span></caption>
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="font-normal">Weather run</th>{rows[0]!.v.map((_, i) => <th key={i} className="px-2 text-right font-normal">Lead {i}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.day} className="border-t"><th scope="row" className="whitespace-nowrap py-1 pr-2 text-left font-normal">{formatDay(r.day)}</th>
            {r.v.map((v, i) => <td key={i} className="px-2 text-right" style={{ background: errorShade(v, scale) }}>{v !== null && r.mark?.[i] ? "≈ " : ""}{v !== null && v > 0 ? "+" : ""}{num(v, digits)}</td>)}
          </tr>))}</tbody>
      </table>
    </div>
  );
}

export default async function AccuracyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = wholeNumber((await searchParams).days, DEFAULT_WINDOW);
  const r = await adminGet<AccuracyData>(`/accuracy?days=${days}`);
  if (r.state === "error") return <LoadError error={r.error} />;
  const { by_lead, calibration, matrix } = r.data;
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
      <Panel title="Inflow NSE by lead day" sub={<><Badge variant="forecast">forecast</Badge> against <Badge variant="measured">measured</Badge> CWC FIN. A full ring is a perfect forecast. Green from {LIMITS.efficiency.warn}, red under {LIMITS.efficiency.bad}.</>}>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {by_lead.map((l) => <Score key={l.lead_day} value={l.inflow_fin.nse} name={`Lead day ${l.lead_day}`} note={`RMSE ${num(l.inflow_fin.rmse, D.flow)} m³/s, ${num(l.inflow_fin.n)} days`} />)}
        </div>
      </Panel>
      <Panel title="Calibrated model" sub={<>Past weather, not forecasts, against our <Badge variant="derived">derived</Badge> inflow.</>}>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {calibration.scores.filter((s) => s.observation_label === "derived").flatMap((s) => [
            <Score key={`${s.period}k`} value={s.kge} name={`KGE, ${s.period}`} note={`PBIAS ${num(s.pbias_pct, D.pct)}%`} />,
            <Score key={`${s.period}n`} value={s.nse} name={`NSE, ${s.period}`} note={`RMSE ${num(s.rmse_cumecs, D.flow)} m³/s`} />])}
        </div>
      </Panel>
      <Panel title="Run matrix" sub="Forecast minus observed, one row per weather run. Orange is too high, blue too low.">
        <div className="grid gap-6 lg:grid-cols-2">
          <Matrix title="Inflow error, m³/s" note="≈ marks days compared with our derived inflow, because CWC sent none." rows={matrix.map((m) => ({ day: m.run_day, v: m.inflow, mark: m.against.map((a) => a === "derived") }))} digits={0} scale={MATRIX_SCALE.flow} />
          <Matrix title="Stage error, m" note="Against measured CWC HHS." rows={matrix.map((m) => ({ day: m.run_day, v: m.level }))} digits={D.efficiency} scale={MATRIX_SCALE.level} />
        </div>
      </Panel>
      <Card className="rounded-2xl" title="Stage (reservoir level)" padded={false}>
        <Against label="measured">CWC HHS. {STAGE_NOTE}</Against>
        <LeadTable rows={by_lead} pick={(x) => x.level} digits={D.level} unit="m" stage />
      </Card>
      <Card className="rounded-2xl" title="Inflow against CWC" padded={false}>
        <Against label="measured">CWC FIN</Against>
        <LeadTable rows={by_lead} pick={(x) => x.inflow_fin} digits={D.flow} unit="m³/s" />
      </Card>
      <Card className="rounded-2xl" title="Inflow against our water balance" padded={false}>
        <Against label="derived">back-calculated inflow; days with a time gap are left out</Against>
        <LeadTable rows={by_lead} pick={(x) => x.inflow_derived} digits={D.flow} unit="m³/s" />
      </Card>
      <Card className="rounded-2xl"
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
