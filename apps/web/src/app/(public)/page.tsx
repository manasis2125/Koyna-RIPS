import type { Metadata } from "next";
import { OverviewClient, type OverviewPayload } from "@/components/data/OverviewClient";
import { EmptyState } from "@/components/ui/EmptyState";
import { loadForecastDiagnostics } from "@/lib/data/forecast";
import { loadGisSummary } from "@/lib/data/gis";
import {
  buildDashboard,
  loadBackcalc,
  loadDaily,
  loadGr4jSim,
  RANGES,
  seasonStart,
  type RangeKey,
} from "@/lib/data/reservoir";
import { ageDays } from "@/lib/format";
import { getReference } from "@/lib/koyna";
import { classifyFreshness } from "@koyna/observability";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
  description: "Current water level, storage, inflow, releases and flood absorption for Koyna (Shivsagar) Dam.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const params = await searchParams;
  const initialRange: RangeKey = RANGES.some((r) => r.key === params.range) ? (params.range as RangeKey) : "season";

  const reference = getReference();
  const table = loadDaily();

  if (!reference || !table) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Shivsagar Reservoir, Koyna Dam</h1>
        <EmptyState title={reference ? "No observation data available" : "Reference data unavailable"}>
          <p>
            Run <span className="font-mono">npm run ingest:ffs</span> locally to populate CWC reservoir observations.
          </p>
        </EmptyState>
      </div>
    );
  }

  const backcalc = loadBackcalc();
  const gr4j = loadGr4jSim();
  const forecast = loadForecastDiagnostics();
  const d = buildDashboard("season", table, reference.storage.deadMcm, reference.storage.liveMcm, reference.levels.frl, backcalc);

  if (!d.asOf) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Shivsagar Reservoir, Koyna Dam</h1>
        <EmptyState title="No reservoir level observations found">
          <p>Check the daily table ingest and QC flags.</p>
        </EmptyState>
      </div>
    );
  }

  const days = ageDays(d.asOf);
  const freshnessState = classifyFreshness(days === null ? null : days * 86_400);
  const gis = loadGisSummary(d.kpis.level.value);
  const catchmentKm2 =
    gis?.catchmentKm2 ?? gis?.units.reduce((s, u) => s + u.areaKm2, 0) ?? reference.catchmentAreaKm2;
  const hindcast72hKge =
    forecast?.hindcast.find((h) => h.model === "ecmwf_ifs025" && h.rain === "lead-corrected k" && h.leadDay === 3)
      ?.kge ?? null;

  const payload: OverviewPayload = {
    asOf: d.asOf,
    modifiedAt: table.modifiedAt,
    ageDays: days,
    freshnessState,
    reference: {
      deadMcm: reference.storage.deadMcm,
      liveMcm: reference.storage.liveMcm,
      frl: reference.levels.frl,
      mwl: reference.levels.mwl,
      mddl: reference.levels.mddl,
      spillwayCrest: reference.levels.spillwayCrest,
      topOfBund: reference.levels.topOfBund,
    },
    latest: {
      levelM: d.kpis.level.value,
      levelChange24h: d.kpis.levelChange24h,
      storageMcm: d.kpis.storage.value,
      storageProvenance: d.kpis.storage.provenance,
      pctLive: d.kpis.pctLive,
      inflowCumecs: d.kpis.inflow.value,
      backcalcCumecs: d.kpis.backcalcLatest.value,
      outflowCumecs: d.kpis.outflow.value,
      rainMm: d.kpis.rain.value,
      freeboardFrlM: d.kpis.freeboardFrlM,
    },
    seasonStart: seasonStart(d.asOf),
    allPoints: table.rows.map((r) => ({
      date: r.date,
      level: r.levelM,
      inflow: r.inflowCumecs,
      backcalc: backcalc?.get(r.date)?.oursInflowCumecs ?? null,
      sim: gr4j?.byDate.get(r.date)?.simInflowCumecs ?? null,
      outflow: r.outflowCumecs,
      rain: r.rainMm,
    })),
    catchmentKm2,
    unitCount: gis?.units.length ?? 19,
    hindcast72hKge,
  };

  return <OverviewClient data={payload} initialRange={initialRange} />;
}
