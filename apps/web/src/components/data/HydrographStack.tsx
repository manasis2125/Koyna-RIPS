"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { day, dayShort, num } from "@/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";

export interface HydroPoint {
  date: string;
  level: number | null;
  inflow: number | null;
  backcalc?: number | null;
  sim?: number | null;
  outflow: number | null;
  rain: number | null;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / magnitude;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * magnitude;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function linePath(values: (number | null | undefined)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || v === undefined) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  return d.trim();
}

export function HydrographStack({
  points,
  frl,
  className,
}: {
  points: HydroPoint[];
  frl: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const [showBackcalc, setShowBackcalc] = useState(true);
  const [showSim, setShowSim] = useState(true);

  const hasBackcalc = useMemo(() => points.some((p) => p.backcalc !== null && p.backcalc !== undefined), [points]);
  const hasSim = useMemo(() => points.some((p) => p.sim !== null && p.sim !== undefined), [points]);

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

  const g = useMemo(() => {
    const n = points.length;
    const w = Math.max(width, 280);
    const isNarrow = w < 520;
    const margin = { top: 14, right: 12, bottom: 26, left: isNarrow ? 40 : 48 };
    const RAIN_H = isNarrow ? 56 : 70;
    const FLOW_H = isNarrow ? 118 : 144;
    const LEVEL_H = isNarrow ? 102 : 122;
    const GAP = 22;
    const innerW = Math.max(80, w - margin.left - margin.right);
    const rainTop = margin.top;
    const flowTop = rainTop + RAIN_H + GAP;
    const levelTop = flowTop + FLOW_H + GAP;
    const height = levelTop + LEVEL_H + margin.bottom;

    const x = (i: number) => (n <= 1 ? margin.left + innerW / 2 : margin.left + (i / (n - 1)) * innerW);

    const rainMax = Math.max(1, ...points.map((p) => p.rain ?? 0));
    const flowMax = Math.max(
      1,
      ...points.map((p) =>
        Math.max(
          p.inflow ?? 0,
          p.outflow ?? 0,
          showBackcalc ? (p.backcalc ?? 0) : 0,
          showSim ? (p.sim ?? 0) : 0,
        ),
      ),
    );
    const levels = points.map((p) => p.level).filter((v): v is number => v !== null);
    let lo = levels.length ? Math.min(...levels) : 0;
    let hi = levels.length ? Math.max(...levels) : 1;
    if (hi - lo < 0.4) {
      lo -= 0.2;
      hi += 0.2;
    } else {
      const pad = (hi - lo) * 0.12;
      lo -= pad;
      hi += pad;
    }

    const yRain = (v: number) => rainTop + (v / rainMax) * RAIN_H;
    const yFlow = (v: number) => flowTop + FLOW_H - (Math.max(0, v) / flowMax) * FLOW_H;
    const yLevel = (v: number) => levelTop + LEVEL_H - ((v - lo) / (hi - lo)) * LEVEL_H;

    const tickCount = isNarrow ? 3 : 4;
    const xIndices =
      n <= 1
        ? [0]
        : isNarrow
          ? [0, Math.floor((n - 1) / 2), n - 1]
          : [0, Math.floor((n - 1) / 3), Math.floor(((n - 1) * 2) / 3), n - 1];

    return {
      n,
      w,
      margin,
      RAIN_H,
      FLOW_H,
      LEVEL_H,
      innerW,
      rainTop,
      flowTop,
      levelTop,
      height,
      x,
      rainMax,
      flowMax,
      lo,
      hi,
      yRain,
      yFlow,
      yLevel,
      barW: Math.max(1.5, Math.min(10, (innerW / Math.max(1, n)) * 0.72)),
      rainTicks: niceTicks(0, rainMax, 2),
      flowTicks: niceTicks(0, flowMax, tickCount),
      levelTicks: niceTicks(lo, hi, tickCount),
      inflowPath: linePath(points.map((p) => p.inflow), x, yFlow),
      backcalcPath: showBackcalc ? linePath(points.map((p) => p.backcalc), x, yFlow) : "",
      simPath: showSim ? linePath(points.map((p) => p.sim), x, yFlow) : "",
      outflowPath: linePath(points.map((p) => p.outflow), x, yFlow),
      levelPath: linePath(points.map((p) => p.level), x, yLevel),
      frlY: frl >= lo && frl <= hi ? yLevel(frl) : null,
      xIndices,
    };
  }, [points, frl, width, showBackcalc, showSim]);

  const activeIndex = hover ?? (points.length > 0 ? points.length - 1 : null);
  const active = activeIndex === null ? null : points[activeIndex] ?? null;

  const updatePointer = (clientX: number, rect: DOMRect) => {
    if (g.n === 0) return;
    const px = ((clientX - rect.left) / rect.width) * g.w;
    const ratio = (px - g.margin.left) / g.innerW;
    setHover(Math.max(0, Math.min(g.n - 1, Math.round(ratio * (g.n - 1)))));
  };

  return (
    <div ref={ref} className={cn("w-full space-y-3", className)}>
      {/* Fixed-height telemetry readout bar + layer toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold text-foreground">
            {active ? day(active.date) : "—"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-rain" />
            <span className="text-muted-foreground">Rain:</span>
            <span className="tnum font-mono font-medium">{num(active?.rain, 1)} mm</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-inflow" />
            <span className="text-muted-foreground">Inflow (Reported):</span>
            <span className="tnum font-mono font-medium">{active?.inflow === null ? "—" : `${num(active?.inflow, 0)} m³/s`}</span>
          </span>
          {hasBackcalc && showBackcalc ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 bg-primary" />
              <span className="text-muted-foreground">Inflow (Calculated):</span>
              <span className="tnum font-mono font-medium">{num(active?.backcalc, 0)} m³/s</span>
            </span>
          ) : null}
          {hasSim && showSim ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full border border-model bg-model/30" />
              <span className="text-muted-foreground">Model Estimate:</span>
              <span className="tnum font-mono font-medium">{num(active?.sim, 0)} m³/s</span>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-outflow" />
            <span className="text-muted-foreground">Released:</span>
            <span className="tnum font-mono font-medium">{num(active?.outflow, 0)} m³/s</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-level" />
            <span className="text-muted-foreground">Level:</span>
            <span className="tnum font-mono font-medium">{num(active?.level, 2)} m</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasBackcalc ? (
            <Button
              type="button"
              size="sm"
              variant={showBackcalc ? "secondary" : "ghost"}
              onClick={() => setShowBackcalc((v) => !v)}
              className="h-7 px-2 text-[11px]"
            >
              Calculated Inflow <Badge variant="derived" className="ml-1 px-1 py-0 text-[9px]">D</Badge>
            </Button>
          ) : null}
          {hasSim ? (
            <Button
              type="button"
              size="sm"
              variant={showSim ? "secondary" : "ghost"}
              onClick={() => setShowSim((v) => !v)}
              className="h-7 px-2 text-[11px]"
            >
              Forecast Model <Badge variant="derived" className="ml-1 px-1 py-0 text-[9px]">D</Badge>
            </Button>
          ) : null}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${g.w} ${g.height}`}
        onPointerMove={(e) => updatePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onClick={(e) => updatePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
        className="block h-auto w-full max-w-full touch-pan-y select-none"
        role="img"
        aria-label={`Stacked hydrograph over ${g.n} days showing rainfall, inflow, water balance, GR4J simulation, outflow and stage.`}
      >
        {/* Rain */}
        <text x={g.margin.left + 4} y={g.rainTop + 11} className="fill-muted-foreground text-[10.5px] font-medium">
          Daily Rainfall (mm)
        </text>
        {g.rainTicks.map((t) => (
          <g key={`r-${t}`}>
            <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.yRain(t)} y2={g.yRain(t)} stroke="var(--border)" strokeDasharray="2 4" />
            <text x={g.margin.left - 6} y={g.yRain(t) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
              {num(t, 0)}
            </text>
          </g>
        ))}
        <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.rainTop} y2={g.rainTop} stroke="var(--line-strong)" />
        {points.map((p, i) => {
          if (p.rain === null || p.rain <= 0) return null;
          const h = (p.rain / g.rainMax) * g.RAIN_H;
          return (
            <rect
              key={`rb-${p.date}`}
              x={g.x(i) - g.barW / 2}
              y={g.rainTop}
              width={g.barW}
              height={Math.max(1.5, h)}
              rx={1}
              fill="var(--data-rain)"
              fillOpacity={0.85}
            />
          );
        })}

        {/* Flows */}
        <text x={g.margin.left + 4} y={g.flowTop + 11} className="fill-muted-foreground text-[10.5px] font-medium">
          Inflow vs Outflow (m³/s)
        </text>
        {g.flowTicks.map((t) => (
          <g key={`f-${t}`}>
            <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.yFlow(t)} y2={g.yFlow(t)} stroke="var(--border)" strokeDasharray="2 4" />
            <text x={g.margin.left - 6} y={g.yFlow(t) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
              {num(t, 0)}
            </text>
          </g>
        ))}
        <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.flowTop + g.FLOW_H} y2={g.flowTop + g.FLOW_H} stroke="var(--line-strong)" />

        {g.simPath ? <path d={g.simPath} fill="none" stroke="var(--data-model)" strokeWidth={1.6} strokeDasharray="4 3" /> : null}
        {g.backcalcPath ? <path d={g.backcalcPath} fill="none" stroke="var(--primary)" strokeWidth={1.75} /> : null}
        {g.inflowPath ? <path d={g.inflowPath} fill="none" stroke="var(--data-inflow)" strokeWidth={2.25} strokeLinejoin="round" /> : null}
        {g.outflowPath ? <path d={g.outflowPath} fill="none" stroke="var(--data-outflow)" strokeWidth={2} strokeLinejoin="round" /> : null}

        {/* Stage */}
        <text x={g.margin.left + 4} y={g.levelTop + 11} className="fill-muted-foreground text-[10.5px] font-medium">
          Reservoir Water Level (m)
        </text>
        {g.levelTicks.map((t) => (
          <g key={`l-${t}`}>
            <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.yLevel(t)} y2={g.yLevel(t)} stroke="var(--border)" strokeDasharray="2 4" />
            <text x={g.margin.left - 6} y={g.yLevel(t) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
              {num(t, 1)}
            </text>
          </g>
        ))}
        {g.frlY !== null ? (
          <g>
            <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.frlY} y2={g.frlY} stroke="var(--warn)" strokeDasharray="4 3" />
            <text x={g.margin.left + g.innerW - 2} y={g.frlY - 4} textAnchor="end" className="fill-warn font-mono text-[10px]">
              FRL {num(frl, 2)} m
            </text>
          </g>
        ) : null}
        <line x1={g.margin.left} x2={g.margin.left + g.innerW} y1={g.levelTop + g.LEVEL_H} y2={g.levelTop + g.LEVEL_H} stroke="var(--line-strong)" />
        {g.levelPath ? <path d={g.levelPath} fill="none" stroke="var(--data-level)" strokeWidth={2.25} strokeLinejoin="round" /> : null}

        {/* X axis labels */}
        {g.xIndices.map((idx, k) => (
          <text
            key={`${idx}-${k}`}
            x={g.x(idx)}
            y={g.height - 6}
            textAnchor={k === 0 ? "start" : k === g.xIndices.length - 1 ? "end" : "middle"}
            className="fill-muted-foreground font-mono text-[10.5px]"
          >
            {points[idx] ? dayShort(points[idx]!.date) : ""}
          </text>
        ))}

        {/* Active crosshair */}
        {activeIndex !== null && active ? (
          <g>
            <line x1={g.x(activeIndex)} x2={g.x(activeIndex)} y1={g.rainTop} y2={g.levelTop + g.LEVEL_H} stroke="var(--foreground)" strokeWidth={1} strokeOpacity={0.35} />
            {active.inflow !== null ? <circle cx={g.x(activeIndex)} cy={g.yFlow(active.inflow)} r={3.5} fill="var(--data-inflow)" /> : null}
            {showBackcalc && active.backcalc !== null && active.backcalc !== undefined ? (
              <rect x={g.x(activeIndex) - 3} y={g.yFlow(active.backcalc) - 3} width={6} height={6} fill="var(--primary)" />
            ) : null}
            {showSim && active.sim !== null && active.sim !== undefined ? (
              <circle cx={g.x(activeIndex)} cy={g.yFlow(active.sim)} r={3} fill="var(--data-model)" />
            ) : null}
            {active.outflow !== null ? <circle cx={g.x(activeIndex)} cy={g.yFlow(active.outflow)} r={3.5} fill="var(--data-outflow)" /> : null}
            {active.level !== null ? <circle cx={g.x(activeIndex)} cy={g.yLevel(active.level)} r={3.5} fill="var(--data-level)" /> : null}
          </g>
        ) : null}
      </svg>
    </div>
  );
}
