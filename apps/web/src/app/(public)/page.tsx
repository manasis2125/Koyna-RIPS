import type { Metadata } from "next";
import Link from "next/link";
import { AbsorptionRibbon } from "@/components/data/AbsorptionRibbon";
import { FigureCaption } from "@/components/data/FigureCaption";
import { HydrographStack, type HydroPoint } from "@/components/data/HydrographStack";
import { LevelLadder } from "@/components/data/LevelLadder";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { MapPanel } from "@/components/map/MapPanel";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Stat } from "@/components/ui/Stat";
import { loadGisSummary } from "@/lib/data/gis";
import { buildDashboard, loadDaily, RANGES, seasonStart, type DailyRow, type RangeKey } from "@/lib/data/reservoir";
import { ageDays, cumecs, day, instant, mcm, mm, num, signed } from "@/lib/format";
import { getReference } from "@/lib/koyna";
import { classifyFreshness } from "@koyna/observability";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reservoir overview",
  description: "Live level, storage, inflow, outflow and flood absorption for the Shivsagar reservoir at Koyna Dam.",
};

const toPoints = (rows: DailyRow[]): HydroPoint[] =>
  rows.map((r) => ({ date: r.date, level: r.levelM, inflow: r.inflowCumecs, outflow: r.outflowCumecs, rain: r.rainMm }));

function RangeTabs({ current }: { current: RangeKey }) {
  return (
    <div role="group" aria-label="Time range" className="inline-flex rounded-[5px] border border-line bg-surface p-0.5">
      {RANGES.map((r) => (
        <Link
          key={r.key}
          href={`/?range=${r.key}`}
          aria-current={r.key === current ? "true" : undefined}
          className={
            r.key === current
              ? "rounded-[3px] bg-brand-soft px-2.5 py-1 text-[12px] font-medium text-brand"
              : "rounded-[3px] px-2.5 py-1 text-[12px] text-ink-2 hover:text-ink"
          }
        >
          {r.label}
        </Link>
      ))}
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const params = await searchParams;
  const range: RangeKey = RANGES.some((r) => r.key === params.range) ? (params.range as RangeKey) : "30d";

  const reference = getReference();
  const table = loadDaily();
  const gis = loadGisSummary();

  if (!reference || !table) {
    return (
      <div className="shell py-10">
        <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Shivsagar reservoir · Koyna Dam</p>
        <h1 className="mt-1 text-[2rem]">Reservoir overview</h1>
        <EmptyState className="mt-6" title={reference ? "No observation data on this deployment" : "Reference data unavailable"}>
          {reference ? (
            <>
              <p>
                The dashboard reads the CWC daily table from the database in production. This deployment has neither a
                database connection nor a local <span className="font-mono">data/ffs/koyna_daily.csv</span>.
              </p>
              <p>
                In a development checkout run <span className="font-mono">npm run ingest:ffs</span> to build the table.
                Nothing is substituted or simulated in its place.
              </p>
            </>
          ) : (
            <p>
              <span className="font-mono">data/reference/koyna_salient_features.json</span> and the reservoir curve are
              missing. Dam constants are never duplicated in the frontend.
            </p>
          )}
        </EmptyState>
      </div>
    );
  }

  const d = buildDashboard(range, table, reference.storage.deadMcm, reference.storage.liveMcm, reference.levels.frl);
  if (!d.asOf) {
    return (
      <div className="shell py-10">
        <h1 className="text-[2rem]">Reservoir overview</h1>
        <EmptyState className="mt-6" title="The daily table has no level observations">
          <p>An empty table is reported as empty. Check the ingest run and the QC flags.</p>
        </EmptyState>
      </div>
    );
  }

  const asOf = d.asOf;
  const days = ageDays(asOf);
  const freshness = classifyFreshness(days === null ? null : days * 86_400);
  const points = toPoints(d.rows);
  const seasonFrom = seasonStart(asOf);
  const seasonPoints = toPoints(table.rows.filter((r) => r.date >= seasonFrom && r.date <= asOf));
  const noInflow = d.rows.length > 0 && d.rows.every((r) => r.inflowCumecs === null);

  const storage = d.kpis.storage.value;
  const pctLive = d.kpis.pctLive;
  const basinArea = gis?.basins.reduce((s, b) => s + b.areaKm2, 0) ?? 0;

  return (
    <>
      <div className="shell pt-8 pb-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Shivsagar reservoir · Koyna Dam</p>
            <h1 className="mt-1 text-[2rem] sm:text-[2.4rem]">Reservoir overview</h1>
            <p className="mt-1 text-[13px] text-ink-2">
              CWC day ending 08:00 IST · observations to <span className="font-medium text-ink">{day(asOf)}</span>
            </p>
          </div>
          <RangeTabs current={range} />
        </div>

        {freshness === "stale" || freshness === "critical" ? (
          <Banner
            variant={freshness === "critical" ? "danger" : "warn"}
            className="mt-4"
            title={`Last observation ${days} ${days === 1 ? "day" : "days"} old`}
          >
            These figures are not live. The newest CWC observation in this dataset is {day(asOf)}; everything on this
            page is a record of that day.{" "}
            <Link href="/about#status" className="underline underline-offset-2">
              Data status
            </Link>
          </Banner>
        ) : null}
      </div>

      <div className="shell grid grid-cols-1 gap-4 pb-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-5"
          title="Reservoir level"
          subtitle={`Measured · ${day(asOf)} · 08:00 IST`}
          actions={<ProvenanceChip kind="measured" />}
        >
          <div className="mb-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="tnum font-mono text-[2.75rem] leading-none tracking-tight">{num(d.kpis.level.value, 2)}</span>
            <span className="text-[13px] text-ink-3">m</span>
            {d.kpis.levelChange24h !== null ? (
              <span className="tnum ml-auto font-mono text-[12px] text-ink-2">{signed(d.kpis.levelChange24h, 2)} m / 24 h</span>
            ) : null}
          </div>
          <LevelLadder
            levels={{
              level: d.kpis.level.value ?? 0,
              frl: reference.levels.frl,
              mwl: reference.levels.mwl,
              mddl: reference.levels.mddl,
              spillwayCrest: reference.levels.spillwayCrest,
              topOfBund: reference.levels.topOfBund,
            }}
          />
        </Card>

        <Card
          className="lg:col-span-7"
          title="Reservoir state"
          subtitle={`All values refer to ${day(asOf)} unless stated`}
        >
          <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
            <Stat
              label="Storage"
              value={num(storage, 0)}
              unit="MCM"
              provenance={<ProvenanceChip kind={d.kpis.storage.provenance} />}
              hint={pctLive === null ? "Live capacity unknown" : `${num(pctLive, 1)}% of live capacity`}
            />
            <Stat
              label="Inflow"
              value={d.kpis.inflow.value === null ? "—" : num(d.kpis.inflow.value, 0)}
              unit="m³/s"
              provenance={<ProvenanceChip kind={d.kpis.inflow.provenance} />}
              hint="CWC FIN · 0 means not computed"
            />
            <Stat
              label="Outflow"
              value={num(d.kpis.outflow.value, 0)}
              unit="m³/s"
              provenance={<ProvenanceChip kind={d.kpis.outflow.provenance} />}
              hint="CWC FOL · releases"
            />
            <Stat
              label="Rain, 24 h"
              value={num(d.kpis.rain.value, 1)}
              unit="mm"
              provenance={<ProvenanceChip kind={d.kpis.rain.provenance} />}
              hint="CWC MPS · catchment"
            />
            <Stat
              label="Net retained"
              value={d.kpis.seasonRetainedMcm === null ? "—" : num(d.kpis.seasonRetainedMcm, 0)}
              unit="MCM"
              provenance={<ProvenanceChip kind={d.kpis.seasonRetainedMcm === null ? "missing" : "derived"} />}
              hint={`This season · ${num(d.kpis.seasonCoverage * 100, 0)}% day coverage`}
            />
            <Stat
              label="Freeboard to FRL"
              value={d.kpis.freeboardFrlM === null ? "—" : num(d.kpis.freeboardFrlM, 2)}
              unit="m"
              provenance={<ProvenanceChip kind="derived" />}
              hint={`FRL ${num(reference.levels.frl, 2)} m`}
            />
          </div>
        </Card>

        <Card
          className="lg:col-span-12"
          title="Rain, flow and stage"
          subtitle="One time axis, one crosshair · CWC day ending 08:00 IST"
          actions={<span className="text-[11px] text-ink-3">{d.rows.length} days</span>}
        >
          <HydrographStack points={points} frl={reference.levels.frl} />
          <FigureCaption>
            Level <span className="font-mono">HHS</span>, inflow <span className="font-mono">FIN</span>, outflow{" "}
            <span className="font-mono">FOL</span> and rain <span className="font-mono">MPS</span> are measured by CWC.
            Missing days break the line; nothing is interpolated across a gap.{" "}
            {noInflow ? "No inflow was reported in this period — FIN = 0 is not a measurement. " : ""}
            Retrieved {instant(table.modifiedAt)} from CWC FFS 032-UKDPUNE.
          </FigureCaption>
        </Card>

        <Card
          className="lg:col-span-7"
          title="Catchment"
          subtitle={
            gis
              ? `${num(gis.catchmentKm2 ?? basinArea, 0)} km² · ${gis.basins.length} GIS basins${gis.streamCount ? ` · ${gis.streamCount} streams` : ""}`
              : "Geometry not available"
          }
        >
          <MapPanel />
          {gis ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-[11.5px] text-ink-3">View basins as a table</summary>
              <table className="mt-2 w-full text-[12px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] text-ink-3">
                    <th className="py-1.5 font-medium">Basin</th>
                    <th className="py-1.5 text-right font-medium">Area (km²)</th>
                    <th className="py-1.5 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {gis.basins.map((b) => (
                    <tr key={b.basinId} className="border-b border-line/60 last:border-0">
                      <td className="py-1.5">{b.name}</td>
                      <td className="tnum py-1.5 text-right font-mono">{num(b.areaKm2, 1)}</td>
                      <td className="tnum py-1.5 text-right font-mono">{num((b.areaKm2 / basinArea) * 100, 1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : null}
          <FigureCaption>
            Basin and stream geometry from the GIS delineation (2026). Names are the delineation&rsquo;s own labels —
            no official sub-basin names are assigned yet. Saturation and runoff are not shown until the
            semi-distributed model produces them.
          </FigureCaption>
        </Card>

        <Card className="lg:col-span-5" title="Flood absorption" subtitle="Cumulative inflow minus outflow, this season">
          <AbsorptionRibbon points={seasonPoints} />
          <FigureCaption>
            <span className="font-medium text-ink-2">Derived</span> from measured inflow and outflow · water balance ·
            evaporation is not subtracted · days with a missing flow are skipped and reported as coverage.
          </FigureCaption>
        </Card>
      </div>

      <div className="shell pb-6">
        <p className="text-[11.5px] leading-5 text-ink-3">
          Gross storage {mcm(reference.storage.grossMcm, 0)} · live {mcm(reference.storage.liveMcm, 0)} · dead{" "}
          {mcm(reference.storage.deadMcm, 0)} · FRL {num(reference.levels.frl, 2)} m · MWL {num(reference.levels.mwl, 2)} m
          · latest outflow {cumecs(d.kpis.outflow.value)} · latest rain {mm(d.kpis.rain.value, 1)}.{" "}
          <Link href="/about" className="underline underline-offset-2">
            Method and limitations
          </Link>
        </p>
      </div>
    </>
  );
}

