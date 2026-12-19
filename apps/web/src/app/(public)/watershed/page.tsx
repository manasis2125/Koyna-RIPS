import type { Metadata } from "next";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { WatershedExplorer } from "@/components/data/WatershedExplorer";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { loadGisSummary } from "@/lib/data/gis";
import { loadDaily } from "@/lib/data/reservoir";
import { num } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Watershed Map",
  description: "Explore all 19 Koyna hydrological sub-watersheds, drainage basins, streams, and submerged reservoir area.",
};

export default function WatershedPage() {
  const daily = loadDaily();
  const latestLevel = daily?.rows.filter((r) => r.levelM !== null).at(-1)?.levelM ?? null;
  const gis = loadGisSummary(latestLevel);

  if (!gis) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Watershed &amp; Sub-Basins</h1>
        <EmptyState title="GIS geometry unavailable">
          <p>Run <span className="font-mono">npm run gis:sync</span> to mirror local catchment files.</p>
        </EmptyState>
      </div>
    );
  }

  const totalUnitArea = gis.units.reduce((s, u) => s + u.areaKm2, 0);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Koyna Watershed ({num(gis.catchmentKm2 ?? totalUnitArea, 0)} km²)
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          All {gis.units.length} sub-watersheds and {gis.basins.length} main basins draining into Shivsagar reservoir, including how much land is submerged at the current water level ({latestLevel ? `${num(latestLevel, 2)} m` : "FRL"}).
        </p>
      </div>

      <Banner variant="info" title="Distributed soil saturation is pending">
        Terrain boundaries and submerged lake areas are live. Per-unit soil moisture and unit runoff will populate once the 19-unit distributed model runs.
      </Banner>

      <Card
        title="Interactive Map & Sub-Watershed Table"
        subtitle={`${gis.units.length} model units · ${gis.streamCount ?? "—"} mapped stream segments`}
        actions={<ProvenanceChip kind="derived" />}
      >
        <WatershedExplorer units={gis.units} basins={gis.basins} currentLevelM={latestLevel} />
      </Card>
    </div>
  );
}
