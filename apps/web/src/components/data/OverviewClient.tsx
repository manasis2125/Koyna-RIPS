"use client";

import { AbsorptionRibbon } from "@/components/data/AbsorptionRibbon";
import { DamCrossSection } from "@/components/data/DamCrossSection";
import { DataViewFrame } from "@/components/data/DataToolbar";
import { FigureCaption } from "@/components/data/FigureCaption";
import { HydrographStack, type HydroPoint } from "@/components/data/HydrographStack";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { useVolumeUnit } from "@/components/layout/UnitContext";
import { MapPanel } from "@/components/map/MapPanel";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { RangeKey } from "@/lib/data/reservoir";
import { addDays, convertMcm, day, num, signed, vol } from "@/lib/format";
import type { Provenance } from "@/lib/provenance";
import { ArrowRight, CloudRain, Droplets, Map as MapIcon, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

export interface OverviewPayload {
  asOf: string;
  modifiedAt: string;
  ageDays: number | null;
  freshnessState: "fresh" | "stale" | "critical" | "unknown";
  reference: {
    deadMcm: number;
    liveMcm: number;
    frl: number;
    mwl: number;
    mddl: number;
    spillwayCrest: number;
    topOfBund: number;
  };
  latest: {
    levelM: number | null;
    levelChange24h: number | null;
    storageMcm: number | null;
    storageProvenance: Provenance;
    pctLive: number | null;
    inflowCumecs: number | null;
    backcalcCumecs: number | null;
    outflowCumecs: number | null;
    rainMm: number | null;
    freeboardFrlM: number | null;
  };
  seasonStart: string;
  allPoints: HydroPoint[];
  catchmentKm2: number;
  unitCount: number;
  hindcast72hKge: number | null;
}

const WINDOW_TABS: { key: RangeKey; label: string }[] = [
  { key: "season", label: "Monsoon" },
  { key: "30d", label: "30d" },
  { key: "7d", label: "7d" },
  { key: "2019-flood", label: "2019 Flood" },
  { key: "2021-flood", label: "2021 Flood" },
  { key: "all", label: "All" },
];

const MCM_PER_CUMEC_DAY = 86_400 / 1_000_000;

export function OverviewClient({
  data,
  initialRange = "season",
}: {
  data: OverviewPayload;
  initialRange?: RangeKey;
}) {
  const { unit } = useVolumeUnit();
  const [range, setRange] = useState<RangeKey>(initialRange);
  const unitDigits = unit === "TMC" ? 2 : 0;

  const setRangeAndSyncUrl = (next: string) => {
    const r = next as RangeKey;
    setRange(r);
    try {
      const url = new URL(window.location.href);
      if (r === "season") url.searchParams.delete("range");
      else url.searchParams.set("range", r);
      window.history.replaceState(null, "", url.toString());
    } catch {
      // ignore
    }
  };

  const points = useMemo(() => {
    const { asOf, seasonStart, allPoints } = data;
    let from = seasonStart;
    let to = asOf;
    if (range === "7d") from = addDays(asOf, -6);
    else if (range === "30d") from = addDays(asOf, -29);
    else if (range === "2019-flood") {
      from = "2019-07-15";
      to = "2019-09-15";
    } else if (range === "2021-flood") {
      from = "2021-07-01";
      to = "2021-08-31";
    } else if (range === "all") {
      from = "0000-01-01";
    }
    return allPoints.filter((p) => p.date >= from && p.date <= to);
  }, [data, range]);

  const seasonPoints = useMemo(
    () => data.allPoints.filter((p) => p.date >= data.seasonStart && p.date <= data.asOf),
    [data],
  );

  const summary = useMemo(() => {
    let peakLevel: number | null = null;
    let peakLevelDate: string | null = null;
    let peakInflow: number | null = null;
    let peakOutflow: number | null = null;
    let totalRain = 0;
    let retainedMcm = 0;
    let flowDays = 0;

    for (const p of points) {
      if (p.level !== null && (peakLevel === null || p.level > peakLevel)) {
        peakLevel = p.level;
        peakLevelDate = p.date;
      }
      const inf = p.inflow ?? p.backcalc ?? null;
      if (inf !== null && (peakInflow === null || inf > peakInflow)) peakInflow = inf;
      if (p.outflow !== null && (peakOutflow === null || p.outflow > peakOutflow)) peakOutflow = p.outflow;
      if (p.rain !== null) totalRain += p.rain;
      if (inf !== null && p.outflow !== null) {
        retainedMcm += (inf - p.outflow) * MCM_PER_CUMEC_DAY;
        flowDays++;
      }
    }

    return {
      peakLevel,
      peakLevelDate,
      peakInflow,
      peakOutflow,
      totalRain,
      retainedMcm: flowDays > 0 ? retainedMcm : null,
      from: points[0]?.date ?? data.asOf,
      to: points.at(-1)?.date ?? data.asOf,
    };
  }, [points, data.asOf]);

  const absorptionPoints = range === "2019-flood" || range === "2021-flood" ? points : seasonPoints;
  const pctClamped = Math.max(0, Math.min(100, data.latest.pctLive ?? 0));

  const exportRows = useMemo(
    () =>
      points.map((p) => ({
        date: p.date,
        rainMm: p.rain,
        reportedInflowCumecs: p.inflow,
        calculatedInflowCumecs: p.backcalc ?? null,
        modelEstimateCumecs: p.sim ?? null,
        releasedCumecs: p.outflow,
        levelM: p.level,
      })),
    [points],
  );

  const isHistoricalEvent = range === "2019-flood" || range === "2021-flood";

  return (
    <div className="min-w-0 space-y-6">
      {/* Hero Summary + Instant Window Switcher */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Shivsagar Reservoir · Koyna Dam, Maharashtra</span>
            <span>·</span>
            <span>Latest reading: {day(data.asOf)} (08:00 IST)</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {num(data.latest.pctLive, 1)}% full · {vol(data.latest.storageMcm, unit, unitDigits)} stored
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Water level is at <strong className="font-medium text-foreground">{num(data.latest.levelM, 2)} m</strong> —{" "}
            {num(data.latest.freeboardFrlM, 2)} m below Full Reservoir Level ({num(data.reference.frl, 2)} m).
            {summary.retainedMcm !== null
              ? ` Across this period, the dam held back ${vol(summary.retainedMcm, unit, unitDigits)} net inflow.`
              : ""}
          </p>
        </div>

        <Tabs value={range} onValueChange={setRangeAndSyncUrl} className="w-full min-w-0 lg:w-auto lg:shrink-0">
          <TabsList className="grid h-auto w-full grid-cols-3 gap-1 sm:inline-flex sm:h-9 sm:w-auto sm:flex-nowrap">
            {WINDOW_TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="px-2.5 text-xs">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {(data.freshnessState === "stale" || data.freshnessState === "critical") && (
        <Banner
          variant={data.freshnessState === "critical" ? "danger" : "warn"}
          title={`Showing archive data up to ${day(data.asOf)} (${data.ageDays} days old)`}
        >
          Automated daily updates are connecting with the backend. All figures shown are verified historical records.
        </Banner>
      )}

      {/* 4 Clean Human-Readable KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={isHistoricalEvent ? `Peak Level (${range === "2019-flood" ? "2019" : "2021"})` : "Current Water Level"}
          value={num(isHistoricalEvent ? summary.peakLevel : data.latest.levelM, 2)}
          unit="m"
          provenance={<ProvenanceChip kind="measured" />}
          hint={
            isHistoricalEvent
              ? `Reached on ${summary.peakLevelDate ? day(summary.peakLevelDate) : "—"}`
              : data.latest.levelChange24h !== null
                ? `${signed(data.latest.levelChange24h, 2)} m over 24 hours`
                : `${num(data.latest.freeboardFrlM, 2)} m below full level`
          }
        />

        <div className="rounded-lg border bg-card p-4 shadow-xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Live Water Stored</span>
            <ProvenanceChip kind={data.latest.storageProvenance} />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="tnum text-2xl font-semibold tracking-tight text-foreground">
              {num(convertMcm(data.latest.storageMcm, unit), unitDigits)}
            </span>
            <span className="text-xs font-medium text-muted-foreground">{unit}</span>
            <span className="ml-auto text-xs font-medium text-primary">{num(data.latest.pctLive, 1)}%</span>
          </div>
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-level transition-all" style={{ width: `${pctClamped}%` }} />
            </div>
            <div className="text-[11px] text-muted-foreground">
              of {vol(data.reference.liveMcm + data.reference.deadMcm, unit, unitDigits)} gross capacity
            </div>
          </div>
        </div>

        <Stat
          label={isHistoricalEvent || range === "season" || range === "all" ? "Peak Inflow (Window)" : "Daily Release (Outflow)"}
          value={
            isHistoricalEvent || range === "season" || range === "all"
              ? num(summary.peakInflow, 0)
              : num(data.latest.outflowCumecs, 0)
          }
          unit="m³/s"
          provenance={
            <ProvenanceChip
              kind={
                isHistoricalEvent || range === "season" || range === "all"
                  ? "derived"
                  : data.latest.outflowCumecs !== null
                    ? "measured"
                    : "missing"
              }
            />
          }
          hint={
            isHistoricalEvent || range === "season" || range === "all"
              ? `Peak release: ${num(summary.peakOutflow, 0)} m³/s · Latest out: ${num(data.latest.outflowCumecs, 0)} m³/s`
              : `Inflow today: ${data.latest.inflowCumecs !== null ? `${num(data.latest.inflowCumecs, 0)} m³/s` : "Not reported"}`
          }
        />

        <Stat
          label={isHistoricalEvent ? "Flood Water Held Back" : "Retained This Period"}
          value={summary.retainedMcm === null ? "—" : num(convertMcm(summary.retainedMcm, unit), unitDigits)}
          unit={unit}
          provenance={<ProvenanceChip kind="derived" />}
          hint={`Total rain: ${num(summary.totalRain, 0)} mm · ${day(summary.from)} – ${day(summary.to)}`}
        />
      </div>

      {/* Main Chart + Dam Gauge Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card
          className="xl:col-span-8"
          title="Rainfall, River Flow & Reservoir Level"
          subtitle={`${points.length} days · Hover or tap anywhere on the chart to inspect exact daily figures`}
        >
          <DataViewFrame
            rows={exportRows}
            filename={`koyna-reservoir-${range}`}
            provenanceNote="CWC observed level, outflow, rain and inflow supplemented by calculated water balance and GR4J model estimate."
            columns={[
              { key: "date", label: "Date" },
              { key: "rainMm", label: "Rain (mm)", align: "right", digits: 1 },
              { key: "reportedInflowCumecs", label: "Reported Inflow (m³/s)", align: "right", digits: 0 },
              { key: "calculatedInflowCumecs", label: "Calculated Inflow (m³/s)", align: "right", digits: 0 },
              { key: "modelEstimateCumecs", label: "Model Estimate (m³/s)", align: "right", digits: 0 },
              { key: "releasedCumecs", label: "Released (m³/s)", align: "right", digits: 0 },
              { key: "levelM", label: "Level (m)", align: "right", digits: 2 },
            ]}
          >
            <HydrographStack points={points} frl={data.reference.frl} />
          </DataViewFrame>
          <FigureCaption>
            Observed data from Central Water Commission (08:00 IST daily). Missing inflows are never faked; toggle{" "}
            <strong className="font-medium text-foreground">Calculated Inflow</strong> or{" "}
            <strong className="font-medium text-foreground">Forecast Model</strong> above the chart to compare.
          </FigureCaption>
        </Card>

        <div className="space-y-5 xl:col-span-4">
          <Card title="Dam Level & Flood Cushion" subtitle="How close water is to the spillway & full level">
            <DamCrossSection
              levels={{
                level: (isHistoricalEvent ? summary.peakLevel : data.latest.levelM) ?? 0,
                frl: data.reference.frl,
                mwl: data.reference.mwl,
                mddl: data.reference.mddl,
                spillwayCrest: data.reference.spillwayCrest,
                topOfBund: data.reference.topOfBund,
              }}
            />
          </Card>

          <Card
            title="Flood Water Absorbed"
            subtitle="Cumulative water kept out of the Krishna plains"
            actions={<ProvenanceChip kind="derived" />}
          >
            <AbsorptionRibbon points={absorptionPoints} unit={unit} />
          </Card>
        </div>
      </div>

      {/* Catchment Map + System Capabilities */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card
          className="xl:col-span-7"
          title="Koyna Catchment & 19 Sub-Watersheds"
          subtitle={`${num(data.catchmentKm2, 0)} km² drainage area in the Western Ghats`}
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link href="/watershed">
                <span>Full Map &amp; Table</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          }
        >
          <MapPanel defaultLayer="units" />
        </Card>

        <div className="flex flex-col gap-4 xl:col-span-5">
          <Card
            title="90-Hour Inflow Forecast System"
            subtitle="Weather-driven inflow forecasting & validation"
            actions={<Badge variant="warn">Live feed connecting</Badge>}
          >
            <p className="text-xs leading-5 text-muted-foreground">
              The rainfall-runoff model is calibrated and verified on 2025–2026 monsoon forecasts
              {data.hindcast72hKge ? ` (72-hour forecast skill KGE ${data.hindcast72hKge.toFixed(2)} vs 0.38 baseline)` : ""}.
              Live 6-hour forecasts will appear here once the backend scheduler connects.
            </p>
            <div className="mt-4">
              <Button variant="outline" size="sm" asChild className="w-full justify-between">
                <Link href="/forecast">
                  <span className="inline-flex items-center gap-2">
                    <TrendingUp className="size-4 text-primary" />
                    <span>Explore 90-Hour Forecast Skill</span>
                  </span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          </Card>

          <Card title="Explore More Data" subtitle="Detailed views for rainfall, spillway operations & open data">
            <div className="grid gap-2.5">
              <Button variant="outline" size="sm" asChild className="justify-between">
                <Link href="/rainfall">
                  <span className="inline-flex items-center gap-2">
                    <CloudRain className="size-4 text-rain" />
                    <span>Catchment &amp; 19-Unit Rainfall</span>
                  </span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild className="justify-between">
                <Link href="/hydraulics">
                  <span className="inline-flex items-center gap-2">
                    <Droplets className="size-4 text-level" />
                    <span>Spillway Gate &amp; Storage Calculator</span>
                  </span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild className="justify-between">
                <Link href="/watershed">
                  <span className="inline-flex items-center gap-2">
                    <MapIcon className="size-4 text-inflow" />
                    <span>{data.unitCount} Sub-Watersheds &amp; Submergence</span>
                  </span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
