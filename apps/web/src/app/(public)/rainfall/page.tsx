import type { Metadata } from "next";
import { FigureCaption } from "@/components/data/FigureCaption";
import { Hyetograph } from "@/components/data/Hyetograph";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { loadDaily, seasonStart } from "@/lib/data/reservoir";
import { addDays, day, instant, month, num } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rainfall",
  description: "Observed daily rainfall at the Koyna catchment, with monthly totals for the current season.",
};

export default function RainfallPage() {
  const table = loadDaily();
  const latest = table?.rows.filter((r) => r.levelM !== null).at(-1) ?? null;

  if (!table || !latest) {
    return (
      <div className="shell py-8">
        <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Rainfall</p>
        <h1 className="mt-1 text-[2rem]">Catchment rainfall</h1>
        <EmptyState className="mt-6" title="No rainfall data on this deployment">
          <p>
            The page reads the same daily CWC table as the dashboard. In a development checkout run{" "}
            <span className="font-mono">npm run ingest:ffs</span>.
          </p>
        </EmptyState>
      </div>
    );
  }

  const asOf = latest.date;
  const last30 = table.rows.filter((r) => r.date >= addDays(asOf, -29) && r.date <= asOf);
  const seasonRows = table.rows.filter((r) => r.date >= seasonStart(asOf) && r.date <= asOf);

  const byMonth = new Map<string, { total: number; wetDays: number; missing: number; days: number }>();
  for (const r of seasonRows) {
    const key = r.date.slice(0, 7);
    const m = byMonth.get(key) ?? { total: 0, wetDays: 0, missing: 0, days: 0 };
    m.days++;
    if (r.rainMm === null) m.missing++;
    else {
      m.total += r.rainMm;
      if (r.rainMm >= 0.1) m.wetDays++;
    }
    byMonth.set(key, m);
  }
  const months = [...byMonth.entries()];
  const seasonTotal = months.reduce((s, [, m]) => s + m.total, 0);
  const seasonWet = months.reduce((s, [, m]) => s + m.wetDays, 0);

  return (
    <div className="shell py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Rainfall</p>
          <h1 className="mt-1 text-[2rem] sm:text-[2.4rem]">Catchment rainfall</h1>
          <p className="mt-1 text-[13px] text-ink-2">
            CWC station 032-UKDPUNE · daily, 08:30 IST reading · to {day(asOf)}
          </p>
        </div>
        <ProvenanceChip kind="measured" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8" title="Last 30 days" subtitle="Daily accumulation, not intensity">
          <Hyetograph bars={last30.map((r) => ({ date: r.date, rainMm: r.rainMm }))} />
          <FigureCaption>
            <span className="font-medium text-ink-2">Measured</span> · CWC <span className="font-mono">MPS</span> ·
            hatched marks are days with no reported value, not zero. Retrieved {instant(table.modifiedAt)}.
          </FigureCaption>
        </Card>

        <Card className="lg:col-span-4" title="This season" subtitle={`Since ${day(seasonStart(asOf))}`}>
          <div className="space-y-4">
            <div>
              <div className="tnum font-mono text-[2rem] leading-none">{num(seasonTotal, 0)}</div>
              <div className="mt-1 text-[11px] tracking-[0.06em] text-ink-3 uppercase">mm total</div>
            </div>
            <dl className="space-y-2 border-t border-line pt-3 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Wet days</dt>
                <dd className="tnum font-mono">{seasonWet}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Days in season</dt>
                <dd className="tnum font-mono">{seasonRows.length}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Days missing</dt>
                <dd className="tnum font-mono">{seasonRows.filter((r) => r.rainMm === null).length}</dd>
              </div>
            </dl>
          </div>
        </Card>

        <Card className="lg:col-span-12" title="Monthly totals" subtitle="Current water year, 1 June onwards">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
                  <th className="py-2 font-medium">Month</th>
                  <th className="py-2 text-right font-medium">Rain (mm)</th>
                  <th className="py-2 text-right font-medium">Wet days</th>
                  <th className="py-2 text-right font-medium">Days with data</th>
                </tr>
              </thead>
              <tbody>
                {months.map(([key, m]) => (
                  <tr key={key} className="border-b border-line/60 last:border-0">
                    <td className="py-2">{month(`${key}-01`)}</td>
                    <td className="tnum py-2 text-right font-mono">{num(m.total, 0)}</td>
                    <td className="tnum py-2 text-right font-mono">{m.wetDays}</td>
                    <td className="tnum py-2 text-right font-mono text-ink-3">
                      {m.days - m.missing} / {m.days}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <FigureCaption>
            Totals sum reported values only. A month with missing days is not scaled up to a full month.
          </FigureCaption>
        </Card>
      </div>

      <Banner variant="info" className="mt-4" title="Hourly intensity is not published yet">
        The FFS record is daily. Intensity hyetographs need an hourly series (IMD or a gauge network); that ingest is not
        built. Daily totals are shown as bars rather than a line because no value exists between the days.
      </Banner>
    </div>
  );
}
