"use client";

import { cn } from "@/lib/cn";
import { day, dayShort, num } from "@/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";

export interface HydroPoint {
  date: string;
  level: number | null;
  inflow: number | null;
  outflow: number | null;
  rain: number | null;
}

const SERIES = [
  { key: "rain", label: "Rain", unit: "mm/day", color: "var(--data-rain)" },
  { key: "inflow", label: "Inflow", unit: "m³/s", color: "var(--data-inflow)" },
  { key: "outflow", label: "Outflow", unit: "m³/s", color: "var(--data-outflow)" },
  { key: "level", label: "Level", unit: "m", color: "var(--data-level)" },
] as const;

/** The same numbers as the chart, in a real table — for screen readers, copying, and print. */
const VIEWS = [
  { id: "chart", label: "Chart" },
  { id: "table", label: "Table" },
] as const;

/** Nice axis ticks: 1/2/5 × 10ⁿ, inside the domain. */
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

function linePath(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  return d.trim();
}

/**
 * Rain, flow and level on one shared time axis and one crosshair.
 *
 * This is the standard hydrological presentation: rain inverted at the top, discharge in the middle,
 * stage at the bottom. It removes three separate legends, makes the causal order obvious (rain → inflow
 * → level), and lets a reader answer "what happened on that day" in one hover.
 *
 * Missing days break the line. Nothing is interpolated across a gap.
 */
export function HydrographStack({ points, frl, className }: { points: HydroPoint[]; frl: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(760);
  const [hover, setHover] = useState<number | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("chart");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    const n = points.length;
    const w = Math.max(width, 320);
    const margin = { top: 10, right: 14, bottom: 26, left: 48 };
    const RAIN_H = 70;
    const FLOW_H = 116;
    const LEVEL_H = 126;
    const GAP = 20;
    const innerW = Math.max(80, w - margin.left - margin.right);
    const rainTop = margin.top;
    const flowTop = rainTop + RAIN_H + GAP;
    const levelTop = flowTop + FLOW_H + GAP;
    const height = levelTop + LEVEL_H + margin.bottom;

    const x = (i: number) => (n <= 1 ? margin.left + innerW / 2 : margin.left + (i / (n - 1)) * innerW);

    const rainMax = Math.max(1, ...points.map((p) => p.rain ?? 0));
    const flowMax = Math.max(1, ...points.map((p) => Math.max(p.inflow ?? 0, p.outflow ?? 0)));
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
    const showFrl = frl >= lo && frl <= hi;

    const rainY = (v: number) => rainTop + RAIN_H - (v / rainMax) * RAIN_H;
    const flowY = (v: number) => flowTop + FLOW_H - (v / flowMax) * FLOW_H;
    const levelY = (v: number) => levelTop + LEVEL_H - ((v - lo) / (hi - lo)) * LEVEL_H;

    return {
      n,
      w,
      margin,
      innerW,
      height,
      rainTop,
      flowTop,
      levelTop,
      RAIN_H,
      FLOW_H,
      LEVEL_H,
      x,
      rainMax,
      flowMax,
      lo,
      hi,
      showFrl,
      rainY,
      flowY,
      levelY,
      barW: Math.max(1, (innerW / Math.max(1, n)) * 0.62),
      flowTicks: niceTicks(0, flowMax, 4),
      levelTicks: niceTicks(lo, hi, 4),
    };
  }, [points, width, frl]);

  const { n, w, x, margin, innerW, height } = g;
  const labelEvery = Math.max(1, Math.ceil(n / (width < 520 ? 3 : 5)));
  const xLabels = points.map((p, i) => ({ i, p })).filter(({ i }) => i % labelEvery === 0 || i === n - 1);

  const hovered = hover !== null ? points[hover] : null;

  return (
    <div className={cn("w-full", className)}>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-2">
            <span aria-hidden className="h-[2px] w-4 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
            <span className="text-ink-3">{s.unit}</span>
          </span>
        ))}
        <div data-print="hide" className="ml-auto flex items-center gap-2">
          <span className="hidden text-[11px] text-ink-3 sm:inline">Hover or focus for a day</span>
          <div role="group" aria-label="Display as" className="flex rounded-[4px] border border-line p-0.5">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => {
                  setView(v.id);
                  setHover(null);
                }}
                className={cn(
                  "h-9 rounded-[3px] px-3 text-[11.5px] transition-colors sm:h-7",
                  view === v.id ? "bg-surface-2 font-medium text-ink" : "text-ink-3 hover:text-ink",
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {view === "table" ? (
        <div className="max-h-[420px] overflow-auto rounded-[4px] border border-line">
          <table className="w-full min-w-[440px] text-[12px]">
            <caption className="sr-only">
              Rainfall, inflow, outflow and reservoir level by day, newest first. A dash means the value was not
              reported.
            </caption>
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-line text-[11px] text-ink-3">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Date
                </th>
                {SERIES.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
                    {s.label} <span className="font-normal">{s.unit}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.date} className="border-b border-line/60 last:border-0">
                  <th
                    scope="row"
                    className="px-3 py-1.5 text-left font-mono text-[11px] font-normal whitespace-nowrap text-ink-2"
                  >
                    {day(p.date)}
                  </th>
                  {SERIES.map((s) => (
                    <td key={s.key} className="tnum px-3 py-1.5 text-right font-mono text-ink">
                      {p[s.key] === null ? (
                        <span className="text-ink-3">—</span>
                      ) : (
                        num(p[s.key]!, s.key === "level" ? 2 : 1)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Kept mounted while the table is shown so the ResizeObserver keeps a live width. */}
      <div ref={ref} className={cn("relative w-full", view === "table" && "hidden")}>
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${w} ${height}`}
          role="img"
          tabIndex={0}
          aria-label="Rainfall, inflow, outflow and reservoir level over time. Missing days are shown as gaps. Use the left and right arrow keys to read individual days."
          className="rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * w;
            const i = Math.round(((px - margin.left) / innerW) * (n - 1));
            setHover(Math.max(0, Math.min(n - 1, i)));
          }}
          onPointerLeave={() => setHover(null)}
          // Touch has no pointerleave, so a tap would leave the tooltip stuck on screen.
          onPointerUp={(e) => {
            if (e.pointerType === "touch") setHover(null);
          }}
          onPointerCancel={() => setHover(null)}
          onFocus={() => setHover((h) => h ?? n - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              setHover((h) => {
                const from = h ?? n - 1;
                const next = e.key === "ArrowLeft" ? from - 1 : from + 1;
                return Math.max(0, Math.min(n - 1, next));
              });
            } else if (e.key === "Home") {
              e.preventDefault();
              setHover(0);
            } else if (e.key === "End") {
              e.preventDefault();
              setHover(n - 1);
            } else if (e.key === "Escape") {
              setHover(null);
            }
          }}
        >
          {/* rain */}
          <text x={margin.left} y={g.rainTop - 1} className="fill-ink-3 text-[10px]">
            RAIN · mm/day
          </text>
          {points.map((p, i) =>
            p.rain === null || p.rain === 0 ? null : (
              <rect
                key={`r${i}`}
                x={x(i) - g.barW / 2}
                y={g.rainY(p.rain)}
                width={g.barW}
                height={g.rainTop + g.RAIN_H - g.rainY(p.rain)}
                fill="var(--data-rain)"
                opacity={0.85}
              />
            ),
          )}
          <line x1={margin.left} x2={margin.left + innerW} y1={g.rainTop + g.RAIN_H} y2={g.rainTop + g.RAIN_H} stroke="var(--line-strong)" strokeWidth={1} />
          <text x={margin.left - 8} y={g.rainTop + 10} textAnchor="end" className="tnum fill-ink-3 text-[10px]">
            {num(g.rainMax, 0)}
          </text>
          <text x={margin.left - 8} y={g.rainTop + g.RAIN_H} textAnchor="end" className="tnum fill-ink-3 text-[10px]">
            0
          </text>

          {/* flows */}
          <text x={margin.left} y={g.flowTop - 2} className="fill-ink-3 text-[10px]">
            FLOW · m³/s
          </text>
          {g.flowTicks.map((t) => (
            <g key={`ft${t}`}>
              <line
                x1={margin.left}
                x2={margin.left + innerW}
                y1={g.flowY(t)}
                y2={g.flowY(t)}
                stroke="var(--line)"
                strokeWidth={1}
                strokeDasharray={t === 0 ? undefined : "2 4"}
              />
              <text x={margin.left - 8} y={g.flowY(t) + 3} textAnchor="end" className="tnum fill-ink-3 text-[10px]">
                {num(t, 0)}
              </text>
            </g>
          ))}
          <path d={linePath(points.map((p) => p.inflow), x, g.flowY)} fill="none" stroke="var(--data-inflow)" strokeWidth={2} strokeLinejoin="round" />
          <path d={linePath(points.map((p) => p.outflow), x, g.flowY)} fill="none" stroke="var(--data-outflow)" strokeWidth={2} strokeLinejoin="round" />

          {/* level */}
          <text x={margin.left} y={g.levelTop - 2} className="fill-ink-3 text-[10px]">
            LEVEL · m
          </text>
          {g.levelTicks.map((t) => (
            <g key={`lt${t}`}>
              <line x1={margin.left} x2={margin.left + innerW} y1={g.levelY(t)} y2={g.levelY(t)} stroke="var(--line)" strokeWidth={1} strokeDasharray="2 4" />
              <text x={margin.left - 8} y={g.levelY(t) + 3} textAnchor="end" className="tnum fill-ink-3 text-[10px]">
                {num(t, 1)}
              </text>
            </g>
          ))}
          {g.showFrl ? (
            <g>
              <line
                x1={margin.left}
                x2={margin.left + innerW}
                y1={g.levelY(frl)}
                y2={g.levelY(frl)}
                stroke="var(--warn)"
                strokeWidth={1.25}
                strokeDasharray="6 3"
              />
              <text x={margin.left + innerW} y={g.levelY(frl) - 4} textAnchor="end" className="fill-warn text-[10px]">
                FRL {num(frl, 2)} m
              </text>
            </g>
          ) : null}
          <path d={linePath(points.map((p) => p.level), x, g.levelY)} fill="none" stroke="var(--data-level)" strokeWidth={2.25} strokeLinejoin="round" />

          {/* x axis */}
          <line x1={margin.left} x2={margin.left + innerW} y1={height - margin.bottom} y2={height - margin.bottom} stroke="var(--line-strong)" strokeWidth={1} />
          {xLabels.map(({ i, p }) => (
            <text key={`x${i}`} x={x(i)} y={height - margin.bottom + 14} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="fill-ink-3 text-[10px]">
              {dayShort(p.date)}
            </text>
          ))}

          {/* crosshair */}
          {hover !== null && hovered ? (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={g.rainTop} y2={height - margin.bottom} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="2 3" />
              {hovered.rain !== null ? <circle cx={x(hover)} cy={g.rainY(hovered.rain)} r={2.5} fill="var(--data-rain)" /> : null}
              {hovered.inflow !== null ? <circle cx={x(hover)} cy={g.flowY(hovered.inflow)} r={3} fill="var(--data-inflow)" /> : null}
              {hovered.outflow !== null ? <circle cx={x(hover)} cy={g.flowY(hovered.outflow)} r={3} fill="var(--data-outflow)" /> : null}
              {hovered.level !== null ? <circle cx={x(hover)} cy={g.levelY(hovered.level)} r={3} fill="var(--data-level)" /> : null}
            </g>
          ) : null}
        </svg>

        {/* Percentages, not SVG user units: the two differ once the container is narrower than 320 px. */}
        {hover !== null && hovered ? (
          <div
            className="pointer-events-none absolute top-1 z-10 w-[178px] rounded-[4px] border border-line bg-surface p-2.5 text-[11.5px] shadow-[0_8px_24px_-12px_rgb(0_0_0/0.35)]"
            style={
              x(hover) / w > 0.58
                ? { left: `${(x(hover) / w) * 100}%`, transform: "translateX(calc(-100% - 10px))" }
                : { left: `${(x(hover) / w) * 100}%`, transform: "translateX(10px)" }
            }
          >
            <div className="mb-1.5 border-b border-line pb-1 font-mono text-[10.5px] text-ink-2">{day(hovered.date)}</div>
            <dl className="space-y-1">
              {SERIES.map((s) => (
                <div key={s.key} className="flex items-baseline justify-between gap-2">
                  <dt className="inline-flex items-center gap-1.5 text-ink-3">
                    <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: s.color }} />
                    {s.label}
                  </dt>
                  <dd className="tnum font-mono text-ink">
                    {hovered[s.key] === null ? "—" : num(hovered[s.key]!, s.key === "level" ? 2 : 1)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}

        {/* Keyboard and screen-reader readout for the same values the tooltip shows. */}
        <p className="sr-only" aria-live="polite">
          {hovered
            ? `${day(hovered.date)}: ${SERIES.map((s) =>
                hovered[s.key] === null
                  ? `${s.label} not reported`
                  : `${s.label} ${num(hovered[s.key]!, s.key === "level" ? 2 : 1)} ${s.unit}`,
              ).join(", ")}`
            : ""}
        </p>
      </div>
    </div>
  );
}

