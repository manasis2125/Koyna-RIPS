import type { Metadata } from "next";
import Link from "next/link";
import { FigureCaption } from "@/components/data/FigureCaption";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { loadDaily } from "@/lib/data/reservoir";
import { ageDays, day, formatAge, instant, num } from "@/lib/format";
import { getReference } from "@/lib/koyna";
import { DISCLAIMER } from "@/lib/site";
import { classifyFreshness } from "@koyna/observability";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "About",
  description: "Purpose, method, sources and limitations of the Koyna RIFS reservoir monitoring project.",
};

const SOURCES = [
  { code: "HHS", field: "Reservoir level", note: "08:00 IST reading" },
  { code: "STR", field: "Storage", note: "Reported; often missing, then derived from the curve" },
  { code: "FIN", field: "Inflow", note: "0 means not computed, treated as missing" },
  { code: "FOL", field: "Outflow", note: "Releases; omits the western powerhouse draw" },
  { code: "MPS", field: "Rain", note: "08:30 IST reading, catchment" },
];

export default function AboutPage() {
  const table = loadDaily();
  const latest = table?.rows.filter((r) => r.levelM !== null).at(-1) ?? null;
  const days = ageDays(latest?.date ?? null);
  const freshness = classifyFreshness(days === null ? null : days * 86_400);
  const reference = getReference();

  return (
    <div className="space-y-6">
      <div className="prose-rifs">
        <p className="text-xs font-medium text-muted-foreground">About the project</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">What this is, and what it is not</h1>
        <p className="mt-3 text-[15px] leading-7 text-ink-2">
          Koyna RIFS is an independent academic project that reconstructs what enters and leaves the Shivsagar
          reservoir at Koyna Dam, and how much monsoon flood water the reservoir holds back. It is built from the
          Central Water Commission&rsquo;s public reservoir record and published as a transparency tool for the public and
          for journalists covering the dam.
        </p>
        <p>
          The reservoir is a mass balance: what comes in, minus what goes out, minus evaporation, equals the change in
          storage. That identity is enforced, not approximated. If a step does not close, the run fails; nothing is
          clipped or silently corrected.
        </p>
      </div>

      <Banner variant="warn" className="mt-6" title="Not an official warning service">
        {DISCLAIMER} Forecasts from this project are academic output and carry model error.
      </Banner>

      <div className="mt-8 grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7" section="§ 01" title="How a number is made" subtitle="Every figure on the site is one of these">
          <dl className="space-y-4 text-[13px] leading-5">
            <div>
              <dt className="flex items-center gap-2 font-medium text-ink">
                <ProvenanceChip kind="measured" /> Measured
              </dt>
              <dd className="mt-1 text-ink-2">
                Reported by CWC and used unmodified. Reservoir level, releases, rainfall and reported storage.
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-ink">
                <ProvenanceChip kind="derived" /> Derived
              </dt>
              <dd className="mt-1 text-ink-2">
                Computed by this project from measured inputs, with a method version: water-balance inflow, storage from
                the curve when CWC does not report it, freeboard, net retention, model metrics.
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-ink">
                <ProvenanceChip kind="forecast" /> Forecast
              </dt>
              <dd className="mt-1 text-ink-2">
                Model output for a future time. Drawn dashed, with an uncertainty band, and never on the same axis as an
                observation without a visible boundary.
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 font-medium text-ink">
                <ProvenanceChip kind="missing" /> Missing
              </dt>
              <dd className="mt-1 text-ink-2">
                Not reported. Rendered as a gap or an em dash, with the reason. Missing data is never interpolated and
                never replaced with zero.
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="lg:col-span-5" section="§ 02" title="Sources" subtitle="CWC FFS station 032-UKDPUNE">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
                <th className="py-2 font-medium">Code</th>
                <th className="py-2 font-medium">Field</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map((s) => (
                <tr key={s.code} className="border-b border-line/60 align-top last:border-0">
                  <td className="py-2 font-mono text-[11.5px]">{s.code}</td>
                  <td className="py-2">
                    <div>{s.field}</div>
                    <div className="text-[11px] text-ink-3">{s.note}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <FigureCaption>CWC day: 24 hours ending 08:00 IST.</FigureCaption>
        </Card>

        <Card className="lg:col-span-12" section="§ 03" title="Model and validation" subtitle="What has been tested, and how well">
          <div className="grid gap-6 md:grid-cols-3">
            <div>
              <div className="tnum font-mono text-[1.75rem] leading-none">0.87</div>
              <p className="mt-1 text-[11px] tracking-[0.06em] text-ink-3 uppercase">NSE · water-balance inflow</p>
              <p className="mt-2 text-[12.5px] leading-5 text-ink-2">
                Back-calculated monsoon inflow against CWC <span className="font-mono">FIN</span>, daily. 0.95 on
                3-day means, KGE 0.93, volume ratio 0.97 over 772 days.
              </p>
            </div>
            <div>
              <div className="tnum font-mono text-[1.75rem] leading-none">0.76</div>
              <p className="mt-1 text-[11px] tracking-[0.06em] text-ink-3 uppercase">KGE · GR4J validation</p>
              <p className="mt-2 text-[12.5px] leading-5 text-ink-2">
                Lumped daily GR4J on ECMWF IFS rain with a calibrated multiplier m = 1.49, validation monsoons 2025–26.
                NSE 0.79; 3-day NSE 0.86.
              </p>
            </div>
            <div>
              <div className="tnum font-mono text-[1.75rem] leading-none">0.71</div>
              <p className="mt-1 text-[11px] tracking-[0.06em] text-ink-3 uppercase">KGE · forecast lead day 3</p>
              <p className="mt-2 text-[12.5px] leading-5 text-ink-2">
                Inflow hindcast with per-lead rain bias correction. Persistence scores 0.38 at the same lead, so the
                model adds skill where it matters.
              </p>
            </div>
          </div>
          <FigureCaption>
            All three are <span className="font-medium text-ink-2">derived</span> metrics from studies 001–004. They
            describe past performance, not a guarantee for the next event.
          </FigureCaption>
        </Card>

        <Card
          className="lg:col-span-12"
          title="Dam Hydraulics & Elevation–Storage Curves"
          subtitle="Interactive spillway gate calculator & mass-consistent curve explorer"
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link href="/hydraulics">Open Dam &amp; Spillway →</Link>
            </Button>
          }
        >
          <p className="text-sm text-muted-foreground">
            Explore spillway discharge across 6 radial gates, dam-foot conduit capacity, and the mass-consistent storage curve (<span className="font-mono">A = dV/dh</span>) on the dedicated{" "}
            <Link href="/hydraulics" className="text-primary underline underline-offset-2">Dam &amp; Spillway</Link> page.
          </p>
        </Card>

        <Card className="lg:col-span-7" section="§ 05" title="Known limitations" subtitle="Stated, not hidden">
          <ul className="space-y-2.5 text-[13px] leading-5 text-ink-2">
            <li>
              <span className="font-medium text-ink">No rain gauges in the catchment.</span> ECMWF IFS rain is
              bias-corrected by a calibrated multiplier; IMD gridded rain is used for timing only because it captures
              22–42 % of the gauge volume on this orographic catchment.
            </li>
            <li>
              <span className="font-medium text-ink">One soil store.</span> The calibrated model is lumped; per-basin
              saturation is not available and is not shown.
            </li>
            <li>
              <span className="font-medium text-ink">Spillway rating is unvalidated.</span> It is derived from design
              drawings; no gate-opening records exist to test it.
            </li>
            <li>
              <span className="font-medium text-ink">Powerhouse draw is missing from releases.</span> The western
              powerhouse is not in <span className="font-mono">FOL</span>; the CEA generation report that would give it
              is not ingested yet.
            </li>
            <li>
              <span className="font-medium text-ink">Forecast pipeline is not built.</span> The model is validated, but
              no operational run is published.
            </li>
          </ul>
        </Card>

        <Card className="lg:col-span-5" section="§ 06" title="Data status" subtitle="Freshness and corrections">
          <div id="status">
            <dl className="space-y-2 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Newest observation</dt>
                <dd className="font-mono">{latest ? day(latest.date) : "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Age</dt>
                <dd className="font-mono">{formatAge(days)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">State</dt>
                <dd className="font-mono">{freshness}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Table updated</dt>
                <dd className="font-mono text-right">{table ? instant(table.modifiedAt) : "—"}</dd>
              </div>
              {reference ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-3">FRL / MWL</dt>
                  <dd className="tnum font-mono">
                    {num(reference.levels.frl, 2)} / {num(reference.levels.mwl, 2)} m
                  </dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="font-sans text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">
                Correction log
              </h3>
              <EmptyState className="mt-2 border-0 bg-transparent p-0" title="No corrections issued">
                <p className="text-[12px]">
                  When a published figure is corrected, the change and its reason are recorded here and in{" "}
                  <span className="font-mono">docs/DECISIONS.md</span>.
                </p>
              </EmptyState>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-12" section="§ 07" title="Citation and terms">
          <p className="text-[13px] leading-6 text-ink-2">
            Cite as: <span className="font-medium text-ink">Koyna RIFS (2026). Koyna Reservoir Intelligence &amp;
            Forecasting System.</span> Academic project. Derived outputs may be reused with attribution; the underlying
            CWC record remains subject to the source&rsquo;s terms. The code and method notes are versioned in the project
            repository.
          </p>
          <p className="mt-3 text-[12px] leading-5 text-ink-3">
            This site does not collect personal data, does not set advertising cookies, and does not log client IP
            addresses. <Link href="/api" className="underline underline-offset-2">API and downloads</Link>.
          </p>
        </Card>
      </div>
    </div>
  );
}
