// no-literals: chart geometry
"use client";

import { Line, YGrid } from "@/components/dashboard/ChartParts";
import { useWidth } from "@/components/dashboard/useWidth";
import { niceTicks, type XY } from "@/lib/chart";
import { DECIMALS, formatDay, num } from "@/lib/format";
import { at, type LakeModel, type LakePoint } from "@/lib/lake";
import type { PointerEvent } from "react";

const L = 46, R = 14, TOP = 12, H = 270, FOOT = 40;
interface Curve { name: string; className: string; dash?: string; pts: { x: number | null; y: number | null }[] }

function CurveChart({ title, text, xName, yName, curves, dots, marks, xMax, yRange, onPoint }: {
  title: string; text: string; xName: string; yName: string; curves: Curve[]; dots: [number | null, number | null][]; marks?: { y: number; label: string }[];
  xMax: number; yRange: [number, number]; onPoint: (x: number, y: number) => void;
}) {
  const [ref, W] = useWidth<HTMLDivElement>(400);
  const xt = niceTicks(0, xMax, W < 380 ? 3 : 4), yt = niceTicks(yRange[0], yRange[1], 6);
  const xTop = xt.at(-1)!, y0 = yt[0]!, y1 = yt.at(-1)!;
  const x = (v: number) => L + (v / xTop) * (W - L - R), y = (v: number) => TOP + (1 - (v - y0) / (y1 - y0)) * (H - FOOT - TOP);
  const point = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === "pointermove" && e.buttons === 0) return;
    const b = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - b.left) / b.width) * W, py = ((e.clientY - b.top) / b.height) * H;
    onPoint(((px - L) / (W - L - R)) * xTop, y0 + (1 - (py - TOP) / (H - FOOT - TOP)) * (y1 - y0));
  };
  return (
    <figure className="curve">
      <figcaption><h3>{title}</h3><p>{text}</p></figcaption>
      <div ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="chart" role="img" aria-label={`${title}. ${text}`} onPointerDown={point} onPointerMove={point}>
          <YGrid ticks={yt} y={y} left={L} right={W - R} />
          {xt.map((t) => <text key={t} x={x(t)} y={H - FOOT + 17} textAnchor={t === xTop ? "end" : "middle"}>{num(t)}</text>)}
          <text x={W - R} y={H - 5} textAnchor="end">{xName}</text>
          <text x={L + 6} y={TOP + 14}>{yName}</text>
          {marks?.map((m) => (
            <g key={m.label}><line x1={L} x2={W - R} y1={y(m.y)} y2={y(m.y)} className="mark-line" /><text x={W - R} y={y(m.y) + 14} textAnchor="end">{m.label}</text></g>
          ))}
          {curves.map((c) => (
            <Line key={c.name} className={c.className} dash={c.dash} width={2.5} pts={c.pts.map((p): XY => [x(p.x ?? 0), p.x === null || p.y === null ? null : y(p.y)])} />
          ))}
          {dots.map(([a, b], i) => (a === null || b === null ? null : <circle key={i} cx={x(a)} cy={y(b)} r={6} className="curve-dot" />))}
        </svg>
      </div>
      {curves.length > 1 ? (
        <ul className="key">
          {curves.map((c) => (
            <li key={c.name} className={c.className}>
              <svg width={26} height={8} aria-hidden><line x1={0} x2={26} y1={4} y2={4} stroke="currentColor" strokeWidth={2.5} strokeDasharray={c.dash} /></svg><span>{c.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </figure>
  );
}

/** Storage, spread and possible release at any level; the same level is drawn on the map above. */
export function LakePanel({ lake, level, reading, onLevel }: { lake: LakeModel; level: number; reading: { day: string; m: number } | null; onLevel: (m: number) => void }) {
  const { points, marks, spread } = lake;
  const lo = points[0]!.level, hi = points.at(-1)!.level;
  const safe = Math.min(hi, Math.max(lo, level));
  const get = (pick: (p: LakePoint) => number | null) => at(points, safe, pick);
  const storage = get((p) => p.storage), official = get((p) => p.official), area = get((p) => p.area), mapped = at(spread, safe, (p) => p.area);
  const spill = get((p) => p.spill), outlet = get((p) => p.outlet);
  const set = (m: number) => onLevel(Number(Math.min(hi, Math.max(lo, m)).toFixed(2)));
  /** Level at which the lake holds a storage. */
  const levelFor = (s: number) => {
    const i = points.findIndex((p) => p.storage >= s);
    if (i <= 0) return i < 0 ? hi : lo;
    const a = points[i - 1]!, b = points[i]!;
    return a.level + ((b.level - a.level) * (s - a.storage)) / (b.storage - a.storage);
  };
  const last = points.at(-1)!;
  return (
    <section className="panel" id="lake" aria-labelledby="lake-h">
      <h2 id="lake-h">The lake at any level</h2>
      <p className="lede">Press anywhere on a curve or move the slider. The map above shows the same level.</p>
      <div className="player">
        <input type="range" min={lo} max={hi} step={0.01} value={safe} aria-label="Lake level for the curves" aria-valuetext={`${num(safe, DECIMALS.level)} metres`} onChange={(e) => set(Number(e.target.value))} />
      </div>
      <dl className="facts lake-facts">
        <div><dt>Level</dt><dd>{num(safe, DECIMALS.level)} <span>m</span><small>{reading && Math.abs(reading.m - safe) < 0.005 ? `measured, ${formatDay(reading.day)}` : "your choice"}</small></dd></div>
        <div><dt>Live storage</dt><dd>{num(storage)} <span>million m³</span><small>{num(((storage ?? 0) / lake.liveAtFull) * 100)}% of full, from the curve</small></dd></div>
        <div><dt>Lake spread</dt><dd>{num(official ?? area, 1)} <span>km²</span><small>{official === null ? "our curve; outside the official table" : "official table"}</small></dd></div>
        <div><dt>Most the gates could pass</dt><dd>{num(spill)} <span>m³/s</span><small>derived, all {lake.dam.gates} fully open</small></dd></div>
        <div><dt>Most the river outlet could pass</dt><dd>{num(outlet)} <span>m³/s</span><small>{outlet === null ? "not worked out this low" : "derived"}</small></dd></div>
      </dl>
      <div className="curves">
        <CurveChart
          title="Level and storage" text="How much usable water the lake holds at each level." xName="Live storage, million m³" yName="Level, m" xMax={last.storage} yRange={[lo, hi]}
          curves={[{ name: "Storage", className: "text-inflow", pts: points.map((p) => ({ x: p.storage, y: p.level })) }]} dots={[[storage, safe]]} onPoint={(_, y) => set(y)}
          marks={[{ y: marks.full, label: "Full" }, { y: marks.crest, label: "Spillway crest" }]}
        />
        <CurveChart
          title="Level and spread" text="How much land is under water at each level." xName="Area, km²" yName="Level, m" xMax={spread.at(-1)!.area} yRange={[lo, hi]}
          curves={[
            { name: "Official table", className: "text-inflow", pts: points.map((p) => ({ x: p.official, y: p.level })) },
            { name: "Corrected so volumes add up", className: "text-foreground", dash: "6 4", pts: points.map((p) => ({ x: p.area, y: p.level })) },
            { name: "Terrain model (the map)", className: "text-outflow", pts: spread.map((p) => ({ x: p.area, y: p.level })) },
          ]} dots={[[official ?? area, safe], [mapped, safe]]} onPoint={(_, y) => set(y)}
        />
        <CurveChart
          title="Storage and discharge" text="The most the spillway could let out, with every gate fully open." xName="Live storage, million m³" yName="Discharge, m³/s" xMax={last.storage} yRange={[0, last.spill]}
          curves={[{ name: "Spillway", className: "text-outflow", pts: points.map((p) => ({ x: p.storage, y: p.spill })) }]} dots={[[storage, spill]]} onPoint={(x) => set(levelFor(x))}
        />
      </div>
      <p className="note">
        Storage and the official spread come from the Water Resources Department’s capacity table; above {num(lake.extrapolatedAbove, 1)} m our curve is extended past it. The corrected area jumps where the table itself changes slope.
        The discharge curve is worked out from the design sizes of the spillway and has never been checked against a gate record. It says what could pass, not what is being released.
      </p>
      <details className="more">
        <summary>The dam in numbers</summary>
        <dl className="dam-facts">{lake.facts.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{num(f.value, f.digits)} {f.unit}</dd></div>)}</dl>
        <p className="note">Published figures (reference). A concrete gravity dam at Koynanagar, Satara district.</p>
      </details>
      <p className="note">Download: <a href="/files/koyna_reservoir_curve.csv">storage curve</a>, <a href="/files/koyna_eac.csv">official table</a>, <a href="/files/koyna_lake_spread.csv">spread by level</a>.</p>
    </section>
  );
}
