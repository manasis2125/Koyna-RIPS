"use client";

import { MapPanel } from "@/components/map/MapPanel";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Basin, ModelUnit } from "@/lib/data/gis";
import { num } from "@/lib/format";
import { Download } from "lucide-react";
import { useMemo, useState } from "react";

type UnitFilter = "all" | "direct-dam" | "submerged" | "top-area";

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function WatershedExplorer({
  units,
  basins,
  currentLevelM,
}: {
  units: ModelUnit[];
  basins: Basin[];
  currentLevelM: number | null;
}) {
  const [filter, setFilter] = useState<UnitFilter>("all");

  const filtered = useMemo(() => {
    switch (filter) {
      case "direct-dam":
        return units.filter((u) => u.drainsToCode === "DAM");
      case "submerged":
        return units.filter((u) => (u.submergedAtLevelKm2 ?? u.submergedFrlKm2) > 1.0);
      case "top-area":
        return [...units].sort((a, b) => b.areaKm2 - a.areaKm2).slice(0, 6);
      default:
        return units;
    }
  }, [units, filter]);

  const totalArea = useMemo(() => units.reduce((s, u) => s + u.areaKm2, 0) || 1, [units]);
  const highlightedCodes = useMemo(() => filtered.map((u) => u.code), [filtered]);

  const exportRows = useMemo(
    () =>
      filtered.map((u) => ({
        code: u.code,
        drainsTo: u.drainsToCode,
        areaKm2: Number(u.areaKm2.toFixed(2)),
        sharePct: Number(((u.areaKm2 / totalArea) * 100).toFixed(1)),
        elevMeanM: u.elevMeanM,
        slopeMeanDeg: Number(u.slopeMeanDeg.toFixed(1)),
        tcKirpichH: Number(u.tcKirpichH.toFixed(2)),
        submergedNowKm2: u.submergedAtLevelKm2 !== null ? Number(u.submergedAtLevelKm2.toFixed(2)) : null,
        submergedFrlKm2: Number(u.submergedFrlKm2.toFixed(2)),
        saturation: "Pending 19-unit model",
      })),
    [filtered, totalArea],
  );

  const exportCsv = () => {
    const header = "Unit,DrainsTo,Area_km2,Share_pct,ElevMean_m,Slope_deg,Tc_h,SubmergedNow_km2,SubmergedFRL_km2,Saturation";
    const lines = exportRows.map((r) =>
      [r.code, r.drainsTo, r.areaKm2, r.sharePct, r.elevMeanM, r.slopeMeanDeg, r.tcKirpichH, r.submergedNowKm2 ?? "", r.submergedFrlKm2, r.saturation].join(","),
    );
    downloadText(`koyna-watershed-19-units-${filter}.csv`, `${header}\n${lines.join("\n")}\n`, "text/csv;charset=utf-8");
  };

  const exportJson = () => {
    downloadText(
      `koyna-watershed-19-units-${filter}.json`,
      `${JSON.stringify({ source: "koyna_units_v2.geojson", count: exportRows.length, units: exportRows }, null, 2)}\n`,
      "application/json;charset=utf-8",
    );
  };

  const basinSum = basins.reduce((s, x) => s + x.areaKm2, 0) || 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `All ${units.length} sub-watersheds` },
              { key: "direct-dam", label: "Drains directly to Dam" },
              { key: "submerged", label: "Submerged > 1 km²" },
              { key: "top-area", label: "Largest 6" },
            ] as const
          ).map((opt) => (
            <Button
              key={opt.key}
              type="button"
              size="sm"
              variant={filter === opt.key ? "default" : "outline"}
              onClick={() => setFilter(opt.key)}
            >
              {opt.label}
            </Button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          Showing {filtered.length} of {units.length} units
          {currentLevelM !== null ? ` · Lake level ${num(currentLevelM, 2)} m` : ""}
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-lg border bg-card p-4 lg:col-span-8">
          <MapPanel defaultLayer="units" highlightedCodes={highlightedCodes} />
        </div>

        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-lg border bg-card p-4">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Main Drainage Basins ({basins.length})</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-2">Basin</TableHead>
                  <TableHead className="px-2 text-right">Area</TableHead>
                  <TableHead className="px-2 text-right">Share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {basins.map((b) => (
                  <TableRow key={b.basinId}>
                    <TableCell className="px-2 font-medium">{b.name}</TableCell>
                    <TableCell className="tnum px-2 text-right font-mono">{num(b.areaKm2, 1)} km²</TableCell>
                    <TableCell className="tnum px-2 text-right font-mono">{num((b.areaKm2 / basinSum) * 100, 1)}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="rounded-lg border bg-muted/40 p-4 text-xs leading-5 text-muted-foreground">
            <div className="mb-1 font-semibold text-foreground">Soil Saturation Status</div>
            All 19 sub-watersheds are always visible by default. Per-unit soil saturation and unit runoff will populate once the distributed hydrological model replaces the basin-wide lumped model.
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Sub-Watershed Morphometry &amp; Submergence ({filtered.length})</h3>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
              <Download className="size-3.5" aria-hidden />
              <span>CSV</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={exportJson}>
              <Download className="size-3.5" aria-hidden />
              <span>JSON</span>
            </Button>
          </div>
        </div>

        <div className="rounded-lg border bg-card">
          <Table className="min-w-[740px]">
            <TableHeader>
              <TableRow>
                <TableHead>Unit</TableHead>
                <TableHead>Drains To</TableHead>
                <TableHead className="text-right">Area (km²)</TableHead>
                <TableHead className="text-right">Mean Elevation</TableHead>
                <TableHead className="text-right">Slope</TableHead>
                <TableHead className="text-right">Response Time</TableHead>
                <TableHead className="text-right">
                  Submerged {currentLevelM ? `@ ${num(currentLevelM, 1)} m` : "(FRL)"}
                </TableHead>
                <TableHead className="text-right">Soil Saturation</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((u) => (
                <TableRow key={u.code}>
                  <TableCell className="font-mono font-semibold">{u.code}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">{u.drainsToCode}</TableCell>
                  <TableCell className="tnum text-right font-mono">{num(u.areaKm2, 2)}</TableCell>
                  <TableCell className="tnum text-right font-mono">{num(u.elevMeanM, 0)} m</TableCell>
                  <TableCell className="tnum text-right font-mono">{num(u.slopeMeanDeg, 1)}°</TableCell>
                  <TableCell className="tnum text-right font-mono">{num(u.tcKirpichH, 2)} h</TableCell>
                  <TableCell className="tnum text-right font-mono">
                    {num(u.submergedAtLevelKm2 ?? u.submergedFrlKm2, 2)} km²
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground">Pending 19-unit</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
