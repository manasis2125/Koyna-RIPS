import type { Metadata } from "next";
import { FigureCaption } from "@/components/data/FigureCaption";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { RainfallExplorer } from "@/components/data/RainfallExplorer";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadUnitRainfallWindow } from "@/lib/data/rainfall";
import { loadDaily, seasonStart } from "@/lib/data/reservoir";
import { addDays, day, instant, month, num } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Catchment Rainfall",
  description: "Observed daily dam gauge rainfall vs calibrated catchment rainfall across all 19 Koyna sub-watersheds.",
};

export default function RainfallPage() {
  const table = loadDaily();
  const latest = table?.rows.filter((r) => r.levelM !== null).at(-1) ?? null;

  if (!table || !latest) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Catchment Rainfall</h1>
        <EmptyState title="No rainfall data available">
          <p>Run <span className="font-mono">npm run ingest:ffs</span> to load daily CWC records.</p>
        </EmptyState>
      </div>
    );
  }

  const asOf = latest.date;
  const from30 = addDays(asOf, -29);
  const last30 = table.rows.filter((r) => r.date >= from30 && r.date <= asOf);
  const ecmwf30 = loadUnitRainfallWindow(from30, asOf);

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
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Catchment Rainfall</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Compare observed rainfall at the dam gauge against bias-corrected weather model rainfall across all 19 sub-watersheds.
        </p>
      </div>

      <Card
        title="30-Day Daily Rainfall & Sub-Watershed Comparison"
        subtitle={`${day(from30)} to ${day(asOf)} · Hatched marks indicate missing days`}
      >
        <RainfallExplorer
          mpsBars={last30.map((r) => ({ date: r.date, rainMm: r.rainMm }))}
          ecmwfData={ecmwf30}
        />
        <FigureCaption>
          Dam gauge readings retrieved {instant(table.modifiedAt)}.
        </FigureCaption>
      </Card>

      <Card
        title="Monthly Rainfall Totals This Water Year"
        subtitle={`Since ${day(seasonStart(asOf))} · ${num(seasonTotal, 0)} mm total across ${seasonWet} wet days`}
        actions={<ProvenanceChip kind="measured" />}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Total Rain (mm)</TableHead>
              <TableHead className="text-right">Wet Days</TableHead>
              <TableHead className="text-right">Data Coverage</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {months.map(([key, m]) => (
              <TableRow key={key}>
                <TableCell className="font-medium">{month(`${key}-01`)}</TableCell>
                <TableCell className="tnum text-right font-mono font-semibold">{num(m.total, 0)}</TableCell>
                <TableCell className="tnum text-right font-mono">{m.wetDays}</TableCell>
                <TableCell className="tnum text-right font-mono text-muted-foreground">
                  {m.days - m.missing} / {m.days} days
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Banner variant="info" title="Sub-daily storm intensity coming later">
        Current records are 24-hour daily totals. Hourly storm intensity and forecast overlays will appear when the live forecast pipeline connects.
      </Banner>
    </div>
  );
}
