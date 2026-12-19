"use client";

import { useVolumeUnit } from "@/components/layout/UnitContext";
import { cn } from "@/lib/cn";
import { convertMcm, day, num, type VolumeUnit } from "@/lib/format";
import { useEffect, useRef, useState } from "react";
import type { HydroPoint } from "./HydrographStack";

const MCM_PER_CUMEC_DAY = 86_400 / 1_000_000;

export function AbsorptionRibbon({
  points,
  unit: unitProp,
  className,
}: {
  points: HydroPoint[];
  unit?: VolumeUnit;
  className?: string;
}) {
  const ctx = useVolumeUnit();
  const unit = unitProp ?? ctx.unit;
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(420);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 120) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const usable = points
    .map((p) => ({
      date: p.date,
      inflow: p.inflow ?? p.backcalc ?? null,
      outflow: p.outflow,
      derivedUsed: p.inflow === null && p.backcalc !== null && p.backcalc !== undefined,
    }))
    .filter((p) => p.inflow !== null && p.outflow !== null);

  const coverage = points.length === 0 ? 0 : usable.length / points.length;

  if (usable.length < 2 || coverage < 0.6) {
    return (
      <div className={cn("rounded-md border border-dashed bg-muted/40 p-5", className)}>
        <p className="text-sm font-semibold text-foreground">Insufficient paired flow data</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Coverage in this window is <span className="font-mono">{num(coverage * 100, 0)}%</span> (CWC reports{" "}
          <span className="font-mono">FIN = 0</span> when uncomputed). Switch to <strong>Season</strong>,{" "}
          <strong>2019 Flood</strong>, or <strong>2021 Flood</strong> to inspect cumulative flood absorption.
        </p>
      </div>
    );
  }

  const cumulative: { date: string; valueMcm: number }[] = [];
  let running = 0;
  for (const p of usable) {
    running += (p.inflow! - p.outflow!) * MCM_PER_CUMEC_DAY;
    cumulative.push({ date: p.date, valueMcm: running });
  }
  const totalDisplay = convertMcm(running, unit) ?? 0;

  const W = Math.max(width, 280);
  const H = 185;
  const m = { top: 12, right: 12, bottom: 24, left: 46 };
  const innerW = W - m.left - m.right;
  const innerH = H - m.top - m.bottom;
  const vals = cumulative.map((c) => convertMcm(c.valueMcm, unit) ?? 0);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const x = (i: number) => m.left + (i / (cumulative.length - 1)) * innerW;
  const y = (v: number) => m.top + innerH - ((v - lo) / span) * innerH;

  const line = vals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(cumulative.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = [lo, lo + span / 2, hi];

  return (
    <div ref={ref} className={cn("w-full space-y-3", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="tnum text-2xl font-semibold text-foreground">
            {num(totalDisplay, unit === "TMC" ? 2 : 0)}{" "}
            <span className="text-xs font-medium text-muted-foreground">{unit}</span>
          </div>
          <div className="text-xs text-muted-foreground">Cumulative inflow minus outflow</div>
        </div>
        <div className="text-right text-[11px] text-muted-foreground">
          since {day(cumulative[0]!.date)} · {num(coverage * 100, 0)}% coverage
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full max-w-full"
        role="img"
        aria-label={`Cumulative net retention, ${num(totalDisplay, unit === "TMC" ? 2 : 0)} ${unit}.`}
      >
        <defs>
          <clipPath id="abs-pos">
            <rect x={0} y={0} width={W} height={y(0)} />
          </clipPath>
          <clipPath id="abs-neg">
            <rect x={0} y={y(0)} width={W} height={H - y(0)} />
          </clipPath>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray={t === 0 ? undefined : "2 4"} />
            <text x={m.left - 6} y={y(t) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
              {num(t, unit === "TMC" ? 1 : 0)}
            </text>
          </g>
        ))}

        <path d={area} fill="var(--data-inflow)" opacity={0.22} clipPath="url(#abs-pos)" />
        <path d={area} fill="var(--data-outflow)" opacity={0.22} clipPath="url(#abs-neg)" />
        <path d={line} fill="none" stroke="var(--data-inflow)" strokeWidth={2.2} strokeLinejoin="round" />

        <line x1={m.left} x2={m.left + innerW} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
        <text x={m.left} y={H - 6} className="fill-muted-foreground font-mono text-[10px]">
          {day(cumulative[0]!.date)}
        </text>
        <text x={m.left + innerW} y={H - 6} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
          {day(cumulative.at(-1)!.date)}
        </text>
      </svg>
    </div>
  );
}
