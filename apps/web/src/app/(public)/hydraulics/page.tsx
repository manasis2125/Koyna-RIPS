import type { Metadata } from "next";
import { HydraulicsExplorer } from "@/components/data/HydraulicsExplorer";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { loadDaily } from "@/lib/data/reservoir";
import { getCurve, getHydraulicsConfig, getOfficialEac, getReference } from "@/lib/koyna";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dam & Spillway",
  description: "Interactive spillway gate calculator, outlet capacity, and elevation-storage curve for Koyna Dam.",
};

export default function HydraulicsPage() {
  const reference = getReference();
  const hydraulics = getHydraulicsConfig();
  const curve = getCurve();
  const officialEac = getOfficialEac();
  const daily = loadDaily();
  const latestLevel = daily?.rows.filter((r) => r.levelM !== null).at(-1)?.levelM ?? reference?.levels.frl ?? 655;

  if (!hydraulics || !curve || !officialEac || !reference) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Dam &amp; Spillway Calculator</h1>
        <EmptyState title="Reference hydraulics files unavailable">
          <p>Check that <span className="font-mono">data/reference/</span> files exist.</p>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Dam &amp; Spillway Operations</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Estimate spillway release, river outlet capacity, and reservoir storage at any water level and radial gate opening.
        </p>
      </div>

      <Banner variant="info" title="Design-based rating curve">
        Spillway and outlet numbers come from dam engineering geometry (<span className="font-mono">{hydraulics.methodVersion}</span>) and are unvalidated because public gate-opening logs are not published.
      </Banner>

      <Card
        title="Spillway Gate & Storage Explorer"
        subtitle="6 radial Tainter gates (12.5 × 9.0 m) · Spillway crest 650.30 m · FRL 659.43 m"
        actions={<ProvenanceChip kind="derived" />}
      >
        <HydraulicsExplorer
          hydraulics={hydraulics}
          consistentCurve={curve}
          officialEac={officialEac}
          initialLevelM={latestLevel}
        />
      </Card>
    </div>
  );
}
