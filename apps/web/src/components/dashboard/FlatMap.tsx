// no-literals: map drawing, sizes in picture units
"use client";

import map from "@/data/map.json";

const KM10 = 10 / map.kmPerUnit;

/** The same map without 3D: for browsers that cannot draw it, and for people who prefer it flat. The lake is at full level. */
export function FlatMap({ colour, picked, moving, label, onPick, onHover }: {
  colour: (code: string) => string; picked: string | null; moving: boolean; label: string; onPick: (code: string) => void; onHover: (code: string | null) => void;
}) {
  const sel = map.units.find((u) => u.code === picked);
  const [dx, dy] = map.dam as [number, number];
  return (
    <svg viewBox={`0 0 ${map.width} ${map.height}`} className={moving ? "map moving" : "map"} role="img" aria-label={label}>
      <image href="/map/relief.webp" width={map.width} height={map.height} className="relief" />
      {map.units.map((u) => (
        <path key={u.code} d={u.d} className={`unit ${colour(u.code)}`} onPointerEnter={() => onHover(u.code)} onPointerLeave={() => onHover(null)} onClick={() => onPick(u.code)} />
      ))}
      {map.streams.map((s) => <path key={s.order} d={s.d} className="stream" strokeWidth={1.2 + s.order * 0.9} />)}
      {map.streams.map((s) => <path key={s.order} d={s.d} className="flow" strokeWidth={0.8 + s.order * 0.6} />)}
      <path d={map.lake.d} className="lake" />
      {sel ? <path d={sel.d} className="unit-picked" /> : null}
      {map.units.map((u) => <text key={u.code} x={u.at[0]} y={u.at[1]! + 7} textAnchor="middle" className="unit-code">{u.name}</text>)}
      <circle cx={dx} cy={dy} r={11} className="dam" />
      <text x={dx - 20} y={dy + 2} textAnchor="end" className="place">Koyna Dam</text>
      <text x={dx - 20} y={dy + 30} textAnchor="end">and rain gauge</text>
      <g transform={`translate(26 ${map.height - 34})`} className="scale"><path d={`M0,-8V0H${KM10}V-8`} /><text x={KM10 / 2} y={-14} textAnchor="middle">10 km</text></g>
      <g transform={`translate(${map.width - 40} 60)`} className="north"><path d="M0,-32L12,4L0,-5L-12,4Z" /><text y={30} textAnchor="middle">N</text></g>
    </svg>
  );
}
