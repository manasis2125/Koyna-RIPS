"use client";

import { DataViewFrame } from "@/components/data/DataToolbar";
import { Hyetograph, type RainBar } from "@/components/data/Hyetograph";
import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import type { CatchmentRainfallData } from "@/lib/data/rainfall";
import { dayShort, num } from "@/lib/format";
import { useMemo, useState } from "react";

export function RainfallExplorer({
  mpsBars,
  ecmwfData,
}: {
  mpsBars: RainBar[];
  ecmwfData: CatchmentRainfallData | null;
}) {
  const [selectedUnit, setSelectedUnit] = useState<string>("CATCHMENT");

  const unitBars: RainBar[] = useMemo(() => {
    if (!ecmwfData) return [];
    if (selectedUnit === "CATCHMENT") {
      return ecmwfData.dates.map((d, i) => ({ date: d, rainMm: ecmwfData.catchmentCorrectedMm[i] ?? 0 }));
    }
    const found = ecmwfData.units.find((u) => u.unit === selectedUnit);
    return found ? found.days.map((d) => ({ date: d.date, rainMm: d.correctedMm })) : [];
  }, [ecmwfData, selectedUnit]);

  const tableRows = useMemo(() => {
    const ecmwfMap = new Map(unitBars.map((b) => [b.date, b.rainMm]));
    return mpsBars.map((b) => ({
      date: b.date,
      mpsRainMm: b.rainMm,
      ecmwfCorrectedMm: ecmwfMap.get(b.date) ?? null,
    }));
  }, [mpsBars, unitBars]);

  const maxUnitTotal = useMemo(
    () => (ecmwfData ? Math.max(1, ...ecmwfData.units.map((u) => u.totalCorrectedMm)) : 1),
    [ecmwfData],
  );

  return (
    <div className="space-y-6">
      <DataViewFrame
        rows={tableRows}
        filename={`koyna-rainfall-${selectedUnit.toLowerCase()}`}
        provenanceNote="Dam gauge CWC MPS (measured) separated from ECMWF IFS * 1.49 (derived)."
        columns={[
          { key: "date", label: "Date" },
          { key: "mpsRainMm", label: "Dam Gauge (mm)", align: "right", digits: 1 },
          {
            key: "ecmwfCorrectedMm",
            label: `${selectedUnit === "CATCHMENT" ? "Catchment Mean" : selectedUnit} (mm)`,
            align: "right",
            digits: 1,
          },
        ]}
        controls={
          ecmwfData ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Sub-watershed:</span>
              <Select value={selectedUnit} onValueChange={setSelectedUnit}>
                <SelectTrigger className="w-[210px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CATCHMENT">All 19 units (Catchment mean)</SelectItem>
                  {ecmwfData.units.map((u) => (
                    <SelectItem key={u.unit} value={u.unit}>
                      {u.unit} · {num(u.totalCorrectedMm, 0)} mm
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null
        }
      >
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-lg border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2 border-b pb-2.5">
              <div>
                <div className="text-sm font-semibold text-foreground">Dam Rain Gauge (Last 30 Days)</div>
                <div className="text-xs text-muted-foreground">Daily observed accumulation at Koyna Dam</div>
              </div>
              <ProvenanceChip kind="measured" />
            </div>
            <Hyetograph bars={mpsBars} />
          </div>

          <div className="rounded-lg border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2 border-b pb-2.5">
              <div>
                <div className="text-sm font-semibold text-foreground">
                  Catchment Estimate · {selectedUnit === "CATCHMENT" ? "All 19 Units" : selectedUnit}
                </div>
                <div className="text-xs text-muted-foreground">Bias-corrected weather model rainfall</div>
              </div>
              <ProvenanceChip kind="derived" />
            </div>
            {unitBars.length > 0 ? (
              <Hyetograph bars={unitBars} />
            ) : (
              <p className="py-12 text-center text-xs text-muted-foreground">
                Model rainfall archive ends prior to {mpsBars.at(-1)?.date ? dayShort(mpsBars.at(-1)!.date) : "latest"}.
              </p>
            )}
          </div>
        </div>
      </DataViewFrame>

      {ecmwfData && ecmwfData.units.length > 0 ? (
        <div className="rounded-lg border bg-card p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Rainfall Across All 19 Sub-Watersheds</h3>
              <p className="text-xs text-muted-foreground">
                Select any sub-watershed to inspect its daily rainfall chart above
              </p>
            </div>
            <ProvenanceChip kind="derived" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {ecmwfData.units.map((u) => {
              const active = selectedUnit === u.unit;
              return (
                <button
                  key={u.unit}
                  type="button"
                  onClick={() => setSelectedUnit(active ? "CATCHMENT" : u.unit)}
                  className={cn(
                    "flex flex-col gap-1.5 rounded-md border p-3 text-left transition-colors",
                    active ? "border-primary bg-brand-soft/60" : "bg-card hover:bg-muted/40",
                  )}
                >
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-semibold text-foreground">{u.unit}</span>
                    <span className="tnum font-mono text-foreground">{num(u.totalCorrectedMm, 0)} mm</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-rain"
                      style={{ width: `${Math.min(100, (u.totalCorrectedMm / maxUnitTotal) * 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>{num(u.weight * 100, 1)}% area</span>
                    <span>Peak {num(u.peakCorrectedMm, 1)} mm</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
