"use client";

import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { useVolumeUnit } from "@/components/layout/UnitContext";
import { Slider } from "@/components/ui/slider";
import { convertMcm, num, type VolumeUnit } from "@/lib/format";
import type { CurvePoint, HydraulicsConfig, OfficialEacPoint } from "@/lib/koyna";
import { useMemo, useState } from "react";

export function HydraulicsExplorer({
  hydraulics,
  consistentCurve,
  officialEac,
  initialLevelM,
  unit: unitProp,
}: {
  hydraulics: HydraulicsConfig;
  consistentCurve: CurvePoint[];
  officialEac: OfficialEacPoint[];
  initialLevelM: number;
  unit?: VolumeUnit;
}) {
  const ctx = useVolumeUnit();
  const unit = unitProp ?? ctx.unit;
  const [levelM, setLevelM] = useState(Number(initialLevelM.toFixed(2)));
  const [gatesOpen, setGatesOpen] = useState(6);
  const [openingM, setOpeningM] = useState(9.0);

  const calc = useMemo(() => {
    const { g, spillway, outlet } = hydraulics;
    const head = Math.max(0, levelM - spillway.crestM);
    const L = gatesOpen * spillway.gateWidthM;
    let spillwayQ = 0;
    let mode: "Below crest" | "Free ogee flow" | "Gated orifice" = "Below crest";

    if (head > 0 && gatesOpen > 0 && openingM > 0) {
      if (openingM >= spillway.gateHeightM - 1e-6 || head <= openingM * 1.2) {
        const cw =
          spillway.designDischargeCumecs /
          (spillway.gates * spillway.gateWidthM * Math.pow(spillway.designHeadM, 1.5));
        spillwayQ = cw * L * Math.pow(head, 1.5);
        mode = "Free ogee flow";
      } else {
        const hCenter = Math.max(0, head - openingM / 2);
        spillwayQ = spillway.gateCd * openingM * L * Math.sqrt(2 * g * hCenter);
        mode = "Gated orifice";
      }
    }

    const area = Math.PI * (outlet.diameterM / 2) ** 2;
    const rh = outlet.diameterM / 4;
    const f = (8 * g * outlet.manningN ** 2) / Math.pow(rh, 1 / 3);
    const kTotal = 1 + outlet.entranceK + (f * outlet.lengthM) / outlet.diameterM;
    const hOut = Math.max(0, levelM - outlet.outletM);
    const outletMaxQ = hOut > 0 ? area * Math.sqrt((2 * g * hOut) / kTotal) : 0;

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
    const minL = 650.3;
    const maxL = hydraulics.spillway.topOfBundM;
    const maxQ = 6000;
    const cw =
      hydraulics.spillway.designDischargeCumecs /
      (hydraulics.spillway.gates * hydraulics.spillway.gateWidthM * Math.pow(hydraulics.spillway.designHeadM, 1.5));

    const pts: { l: number; q: number }[] = [];
    for (let i = 0; i <= 40; i++) {
      const l = minL + (i / 40) * (maxL - minL);
      const h = Math.max(0, l - hydraulics.spillway.crestM);
      const L = gatesOpen * hydraulics.spillway.gateWidthM;
      let q = 0;
      if (h > 0 && gatesOpen > 0 && openingM > 0) {
        if (openingM >= hydraulics.spillway.gateHeightM - 1e-6 || h <= openingM * 1.2) {
          q = cw * L * Math.pow(h, 1.5);
        } else {
          q = hydraulics.spillway.gateCd * openingM * L * Math.sqrt(2 * hydraulics.g * Math.max(0, h - openingM / 2));
        }
      }
      pts.push({ l, q });
    }
    const x = (l: number) => m.left + ((l - minL) / (maxL - minL)) * iW;
    const y = (q: number) => m.top + iH - (Math.min(maxQ, q) / maxQ) * iH;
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
              max={664.4}
              step={0.1}
              value={[levelM]}
              onValueChange={(v) => setLevelM(v[0] ?? levelM)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-foreground">Gates Open</span>
                <span className="tnum font-mono font-semibold">{gatesOpen} / 6</span>
              </div>
              <Slider
                min={0}
                max={6}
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
                max={9}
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
            <div className="mt-0.5 text-[11px] text-muted-foreground">7.6 m tunnel · free outfall assumed</div>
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
          <span className="text-xs font-semibold text-foreground">Spillway Rating Curve (650.30 → 664.48 m)</span>
          <span className="text-[11px] text-muted-foreground">Design curve</span>
        </div>

        <svg viewBox={`0 0 ${ratingPath.W} ${ratingPath.H}`} className="mt-3 w-full" role="img" aria-label="Spillway discharge rating curve">
          {[0, 2000, 4000, 5500].map((q) => (
            <g key={q}>
              <line
                x1={ratingPath.m.left}
                x2={ratingPath.m.left + ratingPath.iW}
                y1={ratingPath.y(q)}
                y2={ratingPath.y(q)}
                stroke="var(--border)"
                strokeDasharray={q === 5500 ? "4 3" : "2 4"}
              />
              <text x={ratingPath.m.left - 6} y={ratingPath.y(q) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
                {num(q, 0)}
              </text>
            </g>
          ))}
          <path d={ratingPath.d} fill="none" stroke="var(--data-outflow)" strokeWidth={2.25} />
          {levelM >= 650.3 ? (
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
            650.3 m (Crest)
          </text>
          <text x={ratingPath.m.left + ratingPath.iW} y={ratingPath.H - 6} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
            664.48 m (Bund)
          </text>
        </svg>

        <p className="mt-3 border-t pt-2.5 text-xs leading-5 text-muted-foreground">
          Spillway discharge is design-based and unvalidated (no public gate-opening records). Western powerhouse diversion
          (~1.43 MU/MCM) is excluded from CWC <span className="font-mono">FOL</span>.
        </p>
      </div>
    </div>
  );
}
