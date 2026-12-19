"use client";

import { AbsorptionRibbon } from "@/components/data/AbsorptionRibbon";
import { DamCrossSection } from "@/components/data/DamCrossSection";
import { DataViewFrame } from "@/components/data/DataToolbar";
import { FigureCaption } from "@/components/data/FigureCaption";
import { HydrographStack } from "@/components/data/HydrographStack";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { FlagGlossary, FlagLine } from "@/components/Flags";
import { useVolumeUnit } from "@/components/layout/UnitContext";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { explainFlag } from "@/lib/flags";
import { convertMcm, DECIMALS, formatDay, num, signed, vol, volumeDigits } from "@/lib/format";
import type { FreshnessSnapshot } from "@/lib/freshness";
import type { DamGeometry } from "@/lib/koyna";
import { DEFAULT_WINDOW, summarize, WINDOWS, windowPoints, type Latest, type OverviewPoint, type WindowKey } from "@/lib/overview";
import { STATION_LINE } from "@/lib/site";
import { useMemo, useState } from "react";

export interface OverviewProps {
  latest: Latest;
  points: OverviewPoint[];
  removedLevels: { day: string; value: number }[];
  freshness: FreshnessSnapshot;
  dam: DamGeometry;
  note: string;
  methodVersion: string;
  initialWindow: WindowKey;
}

const COLUMNS = [
  { key: "date", label: "CWC day" },
  { key: "levelM", label: "Level, measured (m)", align: "right", digits: DECIMALS.level },
  { key: "inflowReported", label: "Inflow, measured (m³/s)", align: "right", digits: DECIMALS.flow },
  { key: "inflowCalculated", label: "Inflow, derived (m³/s)", align: "right", digits: DECIMALS.flow },
  { key: "released", label: "Release, measured (m³/s)", align: "right", digits: DECIMALS.flow },
  { key: "flags", label: "Flags" },
] as const;

export function OverviewClient({ latest, points: all, removedLevels, freshness, dam, note, methodVersion, initialWindow }: OverviewProps) {
  const { unit } = useVolumeUnit();
  const [key, setKey] = useState<WindowKey>(initialWindow);
  const event = WINDOWS.find((w) => w.key === key)?.event;

  const select = (next: string) => {
    setKey(next as WindowKey);
    const url = new URL(window.location.href);
    if (next === DEFAULT_WINDOW) url.searchParams.delete("window");
    else url.searchParams.set("window", next);
    window.history.replaceState(null, "", url.toString());
  };

  const points = useMemo(() => windowPoints(all, key, latest.day), [all, key, latest.day]);
  const summary = useMemo(() => summarize(points), [points]);
  const removed = removedLevels.filter((r) => points.some((p) => p.date === r.day));
  const flags = useMemo(() => [...new Set(points.flatMap((p) => p.flags))], [points]);
  const rows = useMemo(
    () =>
      points.map((p) => ({
        date: p.date, levelM: p.level, inflowReported: p.inflow, inflowCalculated: p.backcalc ?? null,
        released: p.outflow, flags: p.flags.join(" "),
      })),
    [points],
  );
  const pct = latest.pctLive;

  return (
    <div className="min-w-0 space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">
          Shivsagar Reservoir, Koyna Dam · {STATION_LINE} · CWC day {formatDay(latest.day)}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {num(latest.levelM, DECIMALS.level)} m, {num(pct, 0)}% full
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          The water is {num(Math.abs(latest.belowFrlM), DECIMALS.level)} m {latest.belowFrlM >= 0 ? "below" : "above"} the
          full reservoir level of {num(dam.frl, DECIMALS.level)} m. Percent full counts live storage, the water above the lowest
          drawdown level.
        </p>
      </div>

      {freshness.state !== "green" ? (
        <Banner variant={freshness.state === "red" ? "danger" : "warn"} title={freshness.label}>
          These are the newest figures we have, not today&apos;s level.
        </Banner>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Reservoir level"
          value={num(latest.levelM, DECIMALS.level)}
          unit="m"
          provenance={<ProvenanceChip kind="measured" />}
          hint={latest.levelChangeM === null ? "No reading the day before" : `${signed(latest.levelChangeM, DECIMALS.level)} m since the day before`}
        />
        <Stat
          label="Live storage"
          value={num(convertMcm(latest.storageMcm, unit), volumeDigits(unit))}
          unit={unit}
          provenance={<ProvenanceChip kind={latest.storageProvenance} />}
          hint={
            <>
              <span className="mb-1 block h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <span className="block h-full rounded-full bg-level" style={{ width: `${Math.max(0, Math.min(dam.percent, pct ?? 0))}%` }} />
              </span>
              {latest.storageProvenance === "derived" ? "From the level and our storage curve" : "Reported by CWC"}
            </>
          }
        />
        <Stat
          label="Inflow"
          value={num(latest.inflowMeasured ?? latest.inflowDerived, DECIMALS.flow)}
          unit="m³/s"
          provenance={<ProvenanceChip kind={latest.inflowMeasured !== null ? "measured" : latest.inflowDerived !== null ? "derived" : "missing"} />}
          hint={
            <>
              {latest.inflowReportedZero ? "CWC sent 0, which means not computed. " : null}
              {latest.flags.filter((f) => explainFlag(f).tone === "caution" || latest.inflowDerived === null).map((f) => <FlagLine key={f} flag={f} />)}
            </>
          }
        />
        <Stat
          label="Release (outflow)"
          value={num(latest.outflow, DECIMALS.flow)}
          unit="m³/s"
          provenance={<ProvenanceChip kind={latest.outflow === null ? "missing" : "measured"} />}
          hint={latest.outflow === null ? "Not reported by CWC for this day" : "Leaves out the western powerhouse draw"}
        />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{event ? `${event} flood` : "History"}</h2>
          <p className="text-xs text-muted-foreground">
            {summary.from && summary.to ? `${formatDay(summary.from)} to ${formatDay(summary.to)}` : "No levels in this period"}
          </p>
        </div>
        <Tabs value={key} onValueChange={select} className="w-full min-w-0 sm:w-auto">
          <TabsList className="grid h-auto w-full grid-cols-3 gap-1 sm:inline-flex sm:h-9 sm:w-auto">
            {WINDOWS.map((w) => (
              <TabsTrigger key={w.key} value={w.key} className="px-2.5 text-xs">{w.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Highest level" value={num(summary.peakLevel?.value, DECIMALS.level)} unit="m" provenance={<ProvenanceChip kind="measured" />} hint={summary.peakLevel ? formatDay(summary.peakLevel.day) : "No level"} />
        <Stat label="Highest daily inflow" value={num(summary.peakInflow?.value, 0)} unit="m³/s" provenance={<ProvenanceChip kind="measured" />} hint={summary.peakInflow ? formatDay(summary.peakInflow.day) : "CWC reported none"} />
        <Stat label="Highest daily release" value={num(summary.peakOutflow?.value, 0)} unit="m³/s" provenance={<ProvenanceChip kind="measured" />} hint={summary.peakOutflow ? formatDay(summary.peakOutflow.day) : "CWC reported none"} />
        <Stat label="Change in storage" value={signed(convertMcm(summary.storageChangeMcm, unit), volumeDigits(unit))} unit={unit} provenance={<ProvenanceChip kind="derived" />} hint="Last level day minus first, from the storage curve" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card className="xl:col-span-8" title="Inflow, release and reservoir level" subtitle="Hover or tap the chart to read one day. Gaps are days CWC did not report.">
          <DataViewFrame rows={rows} columns={[...COLUMNS]} filename={`koyna-reservoir-${key}`} provenanceNote={`Level, inflow (FIN) and release (FOL) measured by CWC; derived inflow is our water balance ${methodVersion}. FIN = 0 is left blank (not computed).`}>
            <HydrographStack points={points} frl={dam.frl} />
          </DataViewFrame>
          <FigureCaption>
            {note} Solid lines are CWC measurements; the dashed line is our water balance ({methodVersion}).
            {removed.length > 0
              ? ` Left off the chart as likely typing errors in the CWC record: ${removed.map((r) => `${num(r.value, DECIMALS.level)} m on ${formatDay(r.day)}`).join("; ")}.`
              : ""}
          </FigureCaption>
          <div className="mt-4 border-t pt-3"><FlagGlossary flags={flags} /></div>
        </Card>

        <div className="space-y-5 xl:col-span-4">
          <Card title={event ? "Highest level in this flood" : "Level against the dam"} subtitle="Full reservoir level (FRL), maximum water level (MWL) and spillway crest">
            <DamCrossSection levels={{ level: event && summary.peakLevel ? summary.peakLevel.value : latest.levelM, ...dam }} />
          </Card>
          <Card title="Water held back" subtitle="Running total of inflow minus release" actions={<ProvenanceChip kind="derived" />}>
            <AbsorptionRibbon points={points} unit={unit} />
            <FigureCaption>Uses CWC inflow, or our derived inflow on days CWC did not compute one. The change in storage over the same period is {vol(summary.storageChangeMcm, unit)}.</FigureCaption>
          </Card>
        </div>
      </div>
    </div>
  );
}
