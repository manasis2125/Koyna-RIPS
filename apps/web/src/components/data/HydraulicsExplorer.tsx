// no-literals: chart geometry
"use client";

import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { useVolumeUnit } from "@/components/layout/UnitContext";
import { Slider } from "@/components/ui/slider";
import { convertMcm, num, type VolumeUnit } from "@/lib/format";
import type { CurvePoint, OfficialEacPoint } from "@/lib/koyna";
import { outletCapacity, spillwayDischarge, type HydraulicsParams } from "@koyna/hydrology";
import { useMemo, useState } from "react";

export function HydraulicsExplorer({
  hydraulics,
  consistentCurve,
  officialEac,
  initialLevelM,
  unit: unitProp,
}: {
  hydraulics: HydraulicsParams;
  consistentCurve: CurvePoint[];
  officialEac: OfficialEacPoint[];
  initialLevelM: number;
  unit?: VolumeUnit;
}) {
  const ctx = useVolumeUnit();
  const unit = unitProp ?? ctx.unit;
  const [levelM, setLevelM] = useState(Number(initialLevelM.toFixed(2)));
  const [gatesOpen, setGatesOpen] = useState(hydraulics.spillway.gates);
  const [openingM, setOpeningM] = useState(hydraulics.spillway.gateHeightM);

  const calc = useMemo(() => {
    const { spillway } = hydraulics;
    const head = Math.max(0, levelM - spillway.crestM);
    const openings = Array.from({ length: spillway.gates }, (_, i) => (i < gatesOpen ? openingM : 0));
    const result = spillwayDischarge(levelM, openings, hydraulics);
    const regime = result.perGate[0]?.regime;
    const mode = head <= 0 ? "below crest" : regime === "orifice" ? "under the gate" : regime === "free" ? "free flow" : "gates closed";
    const spillwayQ = result.dischargeCumecs;
    const outletMaxQ = outletCapacity(levelM, hydraulics).dischargeCumecs;

    const interp = <T extends { levelM: number }>(arr: T[], pick: (p: T) => number): number | null => {
      if (arr.length < 2 || levelM < arr[0]!.levelM || levelM > arr.at(-1)!.levelM) return null;
      let lo = 0;
      let hi = arr.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (arr[m]!.levelM <= levelM) lo = m;
        else hi = m;
      }
      const a = arr[lo]!;
      const b = arr[hi]!;
      const t = (levelM - a.levelM) / (b.levelM - a.levelM);
      return pick(a) + t * (pick(b) - pick(a));
    };

    const consistentCap = interp(consistentCurve, (p) => p.storageMcm);
    const consistentArea = interp(consistentCurve, (p) => p.areaKm2);
    const officialCap = interp(officialEac, (p) => p.capacityMcm);
    const officialArea = interp(officialEac, (p) => p.areaKm2);

    return { head, spillwayQ, mode, outletMaxQ, consistentCap, consistentArea, officialCap, officialArea };
  }, [hydraulics, consistentCurve, officialEac, levelM, gatesOpen, openingM]);

  const ratingPath = useMemo(() => {
    const W = 440;
    const H = 185;
    const m = { top: 14, right: 14, bottom: 26, left: 48 };
    const iW = W - m.left - m.right;
    const iH = H - m.top - m.bottom;
    const minL = hydraulics.spillway.crestM;
    const maxL = hydraulics.spillway.topOfBundM;
    // Scale to all gates raised at the top of the dam, so the curve is never cut off.
    const allOpen = Array.from({ length: hydraulics.spillway.gates }, () => hydraulics.spillway.gateHeightM);
    const maxQ = spillwayDischarge(maxL, allOpen, hydraulics).dischargeCumecs * 1.05;
    const pts: { l: number; q: number }[] = [];
    for (let i = 0; i <= 40; i++) {
      const l = minL + (i / 40) * (maxL - minL);
      const openings = Array.from({ length: hydraulics.spillway.gates }, (_, k) => (k < gatesOpen ? openingM : 0));
      const q = spillwayDischarge(Math.min(l, maxL), openings, hydraulics).dischargeCumecs;
      pts.push({ l, q });
    }
    const x = (l: number) => m.left + ((l - minL) / (maxL - minL)) * iW;
    const y = (q: number) => m.top + iH - (q / maxQ) * iH;
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.l).toFixed(1)},${y(p.q).toFixed(1)}`).join(" ");
    return { W, H, m, iW, iH, d, x, y };
  }, [hydraulics, gatesOpen, openingM]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">Adjust level and radial gate settings</span>
          <ProvenanceChip kind="derived" detail="Design-based rating (unvalidated: no gate-opening records)" />
        </div>

        <div className="space-y-4 rounded-lg border bg-muted/40 p-4">
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-foreground">Water Level</span>
              <span className="tnum font-mono font-semibold text-primary">{num(levelM, 2)} m</span>
            </div>
            <Slider
              min={625}
              max={Math.floor(hydraulics.spillway.topOfBundM * 10) / 10}
              step={0.1}
              value={[levelM]}
              onValueChange={(v) => setLevelM(v[0] ?? levelM)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-foreground">Gates Open</span>
                <span className="tnum font-mono font-semibold">{gatesOpen} / {hydraulics.spillway.gates}</span>
              </div>
              <Slider
                min={0}
                max={hydraulics.spillway.gates}
                step={1}
                value={[gatesOpen]}
                onValueChange={(v) => setGatesOpen(v[0] ?? gatesOpen)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-foreground">Gate Lift</span>
                <span className="tnum font-mono font-semibold">{num(openingM, 1)} m</span>
              </div>
              <Slider
                min={0}
                max={hydraulics.spillway.gateHeightM}
                step={0.5}
                value={[openingM]}
                onValueChange={(v) => setOpeningM(v[0] ?? openingM)}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-xs text-muted-foreground">Spillway Discharge ({calc.mode})</div>
            <div className="tnum mt-1 text-xl font-semibold text-outflow">
              {num(calc.spillwayQ, 0)} <span className="text-xs font-normal text-muted-foreground">m³/s</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">Head above crest: {num(calc.head, 2)} m</div>
          </div>

          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-xs text-muted-foreground">Dam-Foot Conduit Upper Bound</div>
            <div className="tnum mt-1 text-xl font-semibold text-foreground">
              {num(calc.outletMaxQ, 0)} <span className="text-xs font-normal text-muted-foreground">m³/s</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">{num(hydraulics.outlet.diameterM, 1)} m tunnel · free outfall assumed</div>
          </div>

          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-xs text-muted-foreground">Mass-Consistent Volume</div>
            <div className="tnum mt-1 text-lg font-semibold text-foreground">
              {num(convertMcm(calc.consistentCap, unit), unit === "TMC" ? 2 : 0)}{" "}
              <span className="text-xs font-normal text-muted-foreground">{unit}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">Lake area: {num(calc.consistentArea, 2)} km²</div>
          </div>

          <div className="rounded-lg border bg-card p-3.5">
            <div className="text-xs text-muted-foreground">Official CWC Table</div>
            <div className="tnum mt-1 text-lg font-semibold text-muted-foreground">
              {num(convertMcm(calc.officialCap, unit), unit === "TMC" ? 2 : 0)}{" "}
              <span className="text-xs font-normal text-muted-foreground">{unit}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">Lake area: {num(calc.officialArea, 2)} km²</div>
          </div>
        </div>
      </div>

      <div className="flex flex-col justify-between rounded-lg border bg-card p-4 lg:col-span-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Spillway rating, crest to top of bund</span>
          <span className="text-[11px] text-muted-foreground">Design curve</span>
        </div>

        <svg viewBox={`0 0 ${ratingPath.W} ${ratingPath.H}`} className="mt-3 w-full" role="img" aria-label="Spillway discharge rating curve">
          {[0, 2000, 4000, 6000, 8000].filter((q) => ratingPath.y(q) >= ratingPath.m.top).map((q) => (
            <g key={q}>
              <line
                x1={ratingPath.m.left}
                x2={ratingPath.m.left + ratingPath.iW}
                y1={ratingPath.y(q)}
                y2={ratingPath.y(q)}
                stroke="var(--border)"
                strokeDasharray="2 4"
              />
              <text x={ratingPath.m.left - 6} y={ratingPath.y(q) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
                {num(q, 0)}
              </text>
            </g>
          ))}
          <path d={ratingPath.d} fill="none" stroke="var(--data-outflow)" strokeWidth={2.25} />
          {levelM >= hydraulics.spillway.crestM ? (
            <circle
              cx={ratingPath.x(Math.min(hydraulics.spillway.topOfBundM, levelM))}
              cy={ratingPath.y(calc.spillwayQ)}
              r={4.5}
              fill="var(--data-outflow)"
              stroke="var(--card)"
              strokeWidth={1.5}
            />
          ) : null}
          <text x={ratingPath.m.left} y={ratingPath.H - 6} className="fill-muted-foreground font-mono text-[10px]">
            {num(hydraulics.spillway.crestM, 1)} m (crest)
          </text>
          <text x={ratingPath.m.left + ratingPath.iW} y={ratingPath.H - 6} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
            {num(hydraulics.spillway.topOfBundM, 2)} m (bund)
          </text>
        </svg>

        <p className="mt-3 border-t pt-2.5 text-xs leading-5 text-muted-foreground">
          Spillway discharge is design-based and unvalidated (no public gate-opening records). The western powerhouse draw is not part
          of this number.
        </p>
      </div>
    </div>
  );
}
