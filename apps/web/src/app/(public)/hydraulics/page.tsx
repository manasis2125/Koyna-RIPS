import { HydraulicsExplorer } from "@/components/data/HydraulicsExplorer";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { Unavailable } from "@/components/Unavailable";
import { getLatest } from "@/lib/api";
import { DECIMALS, formatDay, num } from "@/lib/format";
import { getCurve, getHydraulicsParams, getOfficialEac, getReference } from "@/lib/koyna";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dam & Spillway",
  description: "What-if spillway release, outlet capacity and storage at any water level of Koyna Dam.",
};

export default async function HydraulicsPage() {
  const reference = getReference(), hydraulics = getHydraulicsParams(), curve = getCurve(), eac = getOfficialEac();
  const heading = <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Dam and spillway</h1>;
  if (!reference || !hydraulics || !curve || !eac) {
    return <div className="space-y-4">{heading}<Unavailable error="Dam reference files are missing on the server" /></div>;
  }
  const latest = await getLatest();
  const row = latest.ok ? latest.data : null;
  const level = row?.level_m ?? null;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        {heading}
        <p className="max-w-2xl text-sm text-muted-foreground">
          Set a water level and gate opening to see how much the spillway could release.{" "}
          {level !== null
            ? `Starts at the last measured level, ${num(level, DECIMALS.level)} m on ${formatDay(row!.day)}.`
            : `Starts at the full reservoir level, ${num(reference.levels.frl, DECIMALS.level)} m.`}
        </p>
      </div>
      <Banner variant="warn" title="A calculation, not what the gates are doing">
        These figures come from the dam&apos;s design data ({hydraulics.methodVersion}). No public record of gate openings
        exists to check them against.
      </Banner>
      <Card title="Spillway and storage" subtitle={`${hydraulics.spillway.gates} radial gates`} actions={<ProvenanceChip kind="derived" />}>
        <HydraulicsExplorer hydraulics={hydraulics} consistentCurve={curve} officialEac={eac} initialLevelM={level ?? reference.levels.frl} />
      </Card>
    </div>
  );
}
