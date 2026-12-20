// no-literals: chart geometry
"use client";

import { Line, Whisker, YGrid } from "@/components/dashboard/ChartParts";
import { useWidth } from "@/components/dashboard/useWidth";
import { FlagGlossary } from "@/components/Flags";
import { niceTicks, type XY } from "@/lib/chart";
import { explainFlag } from "@/lib/flags";
import { DECIMALS, daysBetween, formatDay, formatDayTick, num } from "@/lib/format";
import { rangeText, type Range } from "@/lib/forecast";
import { DEFAULT_NOW, NOW_WINDOWS, unpack, type Day, type NowWindow, type Series } from "@/lib/series";
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface ForecastPoint { day: string; inflow: number | null; range: Range | null; held: number | null; none: number | null }

const L = 52, R = 10, TOP = 10, FLOW_H = 230, GAP = 42, LEVEL_H = 150, FOOT = 26;
const H = FLOW_H + GAP + LEVEL_H + FOOT;

function readout(d: Day | undefined, f: ForecastPoint | undefined) {
  if (f) {
    const level = f.held ?? f.none;
    return <><b>{formatDay(f.day)}, forecast.</b> Inflow {num(f.inflow, DECIMALS.flow)} m³/s{f.range ? ` (${rangeText(f.range, DECIMALS.flow)})` : ""}{level === null ? "" : `; level ${num(level, DECIMALS.level)} m ${f.held === null ? "if nothing is released" : "if the last release continues"}`}.</>;
  }
  if (!d) return null;
  if (d.level === null && d.inflow === null && d.derived === null && d.release === null) return <><b>{formatDay(d.day)}.</b> No CWC reading.</>;
  const flags = d.flags.filter((x) => explainFlag(x).tone === "caution");
  return (
    <>
      <b>{formatDay(d.day)}.</b> Inflow {num(d.inflow, DECIMALS.flow)} measured, {num(d.derived, DECIMALS.flow)} derived; released{" "}
      {num(d.release, DECIMALS.flow)} m³/s; level {num(d.level, DECIMALS.level)} m.{flags.length > 0 ? ` Flagged: ${flags.join(", ")}.` : ""}
    </>
  );
}

export function NowPanel({ series, forecast, seasonStart }: { series: Series; forecast: ForecastPoint[]; seasonStart: string }) {
  const [win, setWin] = useState<NowWindow>(DEFAULT_NOW);
  const [at, setAt] = useState<number | null>(null);
  const [ref, W] = useWidth<HTMLDivElement>(820);
  const all = useMemo(() => unpack(series), [series]);

  const today = all.at(-1)!.day;
  const span = NOW_WINDOWS.find((w) => w.key === win)!.days ?? daysBetween(seasonStart, today) + 1;
  const obs = all.slice(-span);
  const first = obs[0]!.day;
  const ahead = forecast.filter((f) => f.day > first);
  const n = Math.max(obs.length, ...ahead.map((f) => daysBetween(first, f.day) + 1));
  const ix = (day: string) => daysBetween(first, day);
  const slot = (W - L - R) / n;
  const x = (i: number) => L + (i + 0.5) * slot;

  const flows = [...obs.flatMap((d) => [d.inflow, d.derived, d.release]), ...ahead.flatMap((f) => [f.inflow, f.range?.p90 ?? null])].filter((v) => v !== null);
  const levels = [...obs.map((d) => d.level), ...ahead.flatMap((f) => [f.held, f.none])].filter((v) => v !== null);
  const ft = niceTicks(Math.min(0, ...flows), Math.max(0, ...flows));
  const lt = levels.length ? niceTicks(Math.min(...levels), Math.max(...levels), 3) : [];
  const y = (v: number) => TOP + ((ft.at(-1)! - v) / (ft.at(-1)! - ft[0]!)) * (FLOW_H - TOP);
  const z = (v: number) => FLOW_H + GAP + ((lt.at(-1)! - v) / (lt.at(-1)! - lt[0]!)) * LEVEL_H;
  const line = (pick: (d: Day) => number | null, s: (v: number) => number): XY[] => obs.map((d, i) => { const v = pick(d); return [x(i), v === null ? null : s(v)]; });

  const fx = ahead.length ? L + ix(ahead[0]!.day) * slot : null;
  const every = Math.max(1, Math.ceil(n / (W / 78)));
  const ticks = Array.from({ length: n }, (_, i) => i).filter((i) => (n - 1 - i) % every === 0);
  const dayAt = (i: number) => obs[i];
  const fcAt = (i: number) => ahead.find((f) => ix(f.day) === i);
  const flagged = obs.flatMap((d, i) => (d.derived !== null && d.flags.some((f) => explainFlag(f).tone === "caution") ? [{ d, i }] : []));
  const present = [...new Set(obs.flatMap((d) => d.flags))];

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(n - 1, Math.floor((((e.clientX - b.left) / b.width) * W - L) / slot))));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt((a) => Math.max(0, Math.min(n - 1, a === null ? obs.length - 1 : a + step)));
  };

  return (
    <section className="panel" aria-labelledby="now-h">
      <div className="panel-head">
        <div>
          <h2 id="now-h">Inflow now{ahead.length ? " and over the next days" : ""}</h2>
          <p className="lede">Daily flow in m³/s, with the lake level in metres below it.</p>
        </div>
        <div className="pick" role="group" aria-label="Period shown">
          {NOW_WINDOWS.map((w) => (
            <button key={w.key} type="button" aria-pressed={w.key === win} onClick={() => { setWin(w.key); setAt(null); }}>{w.label}</button>
          ))}
        </div>
      </div>
      <ul className="key">
        <li className="k-in">Inflow, measured</li>
        <li className="k-derived">Inflow, derived</li>
        <li className="k-out">Released, measured</li>
        <li className="k-level">Level, measured</li>
        {ahead.length ? <li className="k-forecast">Forecast</li> : null}
        {ahead.some((f) => f.range) ? <li className="k-range">Range of the weather runs</li> : null}
      </ul>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="chart" role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)}
          onKeyDown={key} onBlur={() => setAt(null)}
          aria-label={`Inflow, release and lake level from ${formatDay(first)}${ahead.length ? `, with the forecast to ${formatDay(ahead.at(-1)!.day)}` : ""}. Use the left and right arrow keys to read each day.`}
        >
          {fx !== null ? <rect x={fx} y={TOP} width={W - R - fx} height={H - FOOT - TOP} className="forecast-band" /> : null}
          <YGrid ticks={ft} y={y} left={L} right={W - R} />
          <YGrid ticks={lt} y={z} left={L} right={W - R} digits={lt.length > 1 && lt[1]! - lt[0]! < 1 ? 1 : 0} />
          <text x={L} y={FLOW_H + GAP - 14} className="chart-title">Lake level, m</text>
          {fx !== null ? <text x={fx - 8} y={TOP + 14} textAnchor="end" className="chart-title halo">Forecast begins</text> : null}
          <Line pts={line((d) => d.derived, y)} className="text-inflow" width={1.75} dash="5 4" />
          <Line pts={line((d) => d.release, y)} className="text-outflow" width={2.5} />
          <Line pts={line((d) => d.inflow, y)} className="text-inflow" width={2.5} />
          <Line pts={line((d) => d.level, z)} className="text-foreground" width={2.5} />
          {slot >= 6 ? flagged.map(({ d, i }) => <circle key={d.day} data-flagged={d.day} cx={x(i)} cy={y(d.derived!)} r={3} className="dot-open text-inflow" />) : null}
          {ahead.map((f) => (
            <g key={f.day} data-forecast={f.day}>
              {f.range ? <Whisker x={x(ix(f.day))} y0={y(f.range.p10)} y1={y(f.range.p90)} className="text-inflow" /> : null}
              {f.inflow !== null ? <circle cx={x(ix(f.day))} cy={y(f.inflow)} r={4.5} className="dot-open text-inflow" strokeWidth={2.5} /> : null}
              {f.none !== null ? <circle cx={x(ix(f.day))} cy={z(f.none)} r={2.75} className="text-muted-foreground" fill="currentColor" /> : null}
              {f.held !== null ? <circle cx={x(ix(f.day))} cy={z(f.held)} r={4} className="dot-open text-foreground" /> : null}
            </g>
          ))}
          {ticks.map((i) => {
            const day = dayAt(i)?.day ?? fcAt(i)?.day;
            return day ? <text key={i} x={x(i)} y={H - 6} textAnchor={i === n - 1 ? "end" : "middle"} className="axis-text">{formatDayTick(day)}</text> : null;
          })}
          {at !== null ? <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - FOOT} className="cursor-line" /> : null}
        </svg>
      </div>
      <p className="tip" aria-live="polite">
        {at === null ? <>Point at or touch the chart to read a day.{ahead.some((f) => f.none !== null) ? " In the forecast, rings assume the last release continues and solid dots assume none." : ""}</> : readout(dayAt(at), fcAt(at))}
      </p>
      <details className="more"><summary>About the derived inflow and its flags</summary><FlagGlossary flags={present} /></details>
    </section>
  );
}
