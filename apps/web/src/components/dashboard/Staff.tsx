// no-literals: drawing, sizes in picture units
import { DECIMALS, num } from "@/lib/format";
import type { LakeModel } from "@/lib/lake";
import { useId, type CSSProperties, type ReactNode } from "react";

const TOP = 14, H = 306, VIEW = 340;
const shift = (y: number) => ({ "--y": `${y}px` }) as CSSProperties;

/** Water in a glass: it slides to its level and is cut to the shape of the glass. */
function Water({ x, width, y, rx = 0 }: { x: number; width: number; y: number; rx?: number }) {
  const id = useId();
  return (
    <>
      <clipPath id={id}><rect x={x} y={TOP} width={width} height={H} rx={rx} /></clipPath>
      <g clipPath={`url(#${id})`}>
        <g className="g-water" style={shift(y)}>
          <rect x={x} y={0} width={width} height={VIEW} className="g-fill" />
          <rect x={x} y={0} width={width} height={2.5} className="g-skin" />
        </g>
      </g>
    </>
  );
}

/** The lake from its lowest working level to the top of the dam: a tick for each metre, the marks of the dam, and a float at the water. */
export function LevelGauge({ level, lake, onLevel }: { level: number | null; lake: LakeModel; /** Makes the gauge a control. */ onLevel?: (m: number) => void }) {
  const from = lake.marks.mddl, to = lake.marks.top;
  const y = (m: number) => TOP + (1 - (Math.min(to, Math.max(from, m)) - from) / (to - from)) * H;
  const metres = Array.from({ length: Math.floor(to) - Math.ceil(from) + 1 }, (_, i) => Math.ceil(from) + i);
  const marks = [{ m: to, label: "Top" }, { m: lake.marks.full, label: "Full" }, { m: lake.marks.crest, label: "Crest" }, { m: from, label: "Lowest" }];
  const free = (m: number) => level === null || Math.abs(y(m) - y(level)) > 15;
  const label = level === null ? "Lake level gauge, no reading" : `Lake level gauge at ${num(level, DECIMALS.level)} metres`;
  return (
    <div className="gauge-box">
      <svg viewBox={`0 0 126 ${VIEW}`} className="instrument" role="img" aria-label={label}>
        <rect x={34} y={TOP - 5} width={34} height={H + 10} rx={4} className="g-case" />
        <rect x={38} y={TOP} width={26} height={H} className="g-glass" />
        {level === null ? null : <Water x={38} width={26} y={y(level)} />}
        {metres.map((m) => <line key={m} x1={64} x2={64 - (m % 10 ? (m % 5 ? 6 : 11) : 17)} y1={y(m)} y2={y(m)} className={m % 10 ? "g-tick" : "g-tick g-ten"} />)}
        {metres.filter((m) => m % 10 === 0).map((m) => <text key={m} x={30} y={y(m) + 4} textAnchor="end">{m}</text>)}
        {marks.map((k) => (
          <g key={k.label}>
            <line x1={34} x2={74} y1={y(k.m)} y2={y(k.m)} className={k.label === "Full" ? "g-mark g-full" : "g-mark"} />
            {free(k.m) ? <text x={78} y={y(k.m) + 4}>{k.label}</text> : null}
          </g>
        ))}
        {level === null ? <text x={78} y={VIEW / 2}>No data</text> : (
          <g className="g-float" style={shift(y(level))}>
            <path d="M58,0L72,-7V7Z" />
            <text x={76} y={5}>{num(level, DECIMALS.level)}</text>
          </g>
        )}
      </svg>
      {onLevel && level !== null ? (
        <input type="range" className="gauge-drag" min={from} max={to} step={0.01} value={level} aria-label="Lake level, metres" aria-valuetext={`${num(level, DECIMALS.level)} metres`} onChange={(e) => onLevel(Number(e.target.value))} />
      ) : null}
    </div>
  );
}

/** One metre of the painted board at the water, read in centimetres as an observer does. `before` is the previous day's line. */
export function StaffCloseUp({ level, before }: { level: number; before: number | null }) {
  const base = Math.floor(level * 2 - 0.5) / 2, y = (m: number) => TOP + (1 - (m - base)) * H; // keeps the water in the middle half
  const tenths = Array.from({ length: 10 }, (_, i) => base + i / 10), E = H / 10 / 10;
  const seen = before !== null && before > base && before < base + 1;
  return (
    <svg viewBox={`0 0 134 ${VIEW}`} className="instrument" role="img" aria-label={`Close-up of the staff at ${num(level, DECIMALS.level)} metres`}>
      <rect x={6} y={TOP} width={62} height={H} className="staff-board" />
      {tenths.map((m, i) => (
        // the E of a staff gauge: two-centimetre bars, joined over the lower half of each decimetre
        <g key={m} className={i % 2 ? "staff-red" : "staff-black"} transform={`translate(0 ${y(m + 0.1)})`}>
          {[1, 3, 5, 7, 9].map((k) => <rect key={k} x={6} y={k * E} width={k > 4 ? 24 : 15} height={E} />)}
          <rect x={6} y={5 * E} width={7} height={5 * E} />
          <text x={34} y={8.6 * E}>{num(m, 1).slice(-3)}</text>
        </g>
      ))}
      <g className="g-water" style={shift(y(level))}>
        <rect x={0} y={0} width={74} height={VIEW} className="g-over" />
        <rect x={0} y={0} width={74} height={2.5} className="g-skin" />
      </g>
      {seen ? <g><line x1={0} x2={82} y1={y(before)} y2={y(before)} className="g-mark" /><text x={76} y={y(before) + (before > level ? -5 : 13)}>day before</text></g> : null}
    </svg>
  );
}

/** Live storage as a tank, cut at each quarter. Above 100% the lake stands over its full level. */
export function TankGauge({ pct }: { pct: number | null }) {
  const top = 120, y = (p: number) => TOP + (1 - Math.min(top, Math.max(0, p)) / top) * H;
  return (
    <svg viewBox={`0 0 126 ${VIEW}`} className="instrument" role="img" aria-label={pct === null ? "Storage tank, no figure" : `Storage tank, ${num(pct)}% of full`}>
      <rect x={10} y={TOP - 5} width={74} height={H + 10} rx={4} className="g-case" />
      <rect x={14} y={TOP} width={66} height={H} className="g-glass" />
      {pct === null ? null : <Water x={14} width={66} y={y(pct)} />}
      {[25, 50, 75, 100].map((p) => <g key={p}><line x1={p === 100 ? 10 : 14} x2={p === 100 ? 90 : 80} y1={y(p)} y2={y(p)} className={p === 100 ? "g-mark g-full" : "g-cut"} /><text x={p === 100 ? 94 : 90} y={y(p) + 4}>{p === 100 ? "Full" : p}</text></g>)}
      <text x={47} y={Math.min(VIEW - 30, (pct === null ? VIEW / 2 : y(pct)) + 26)} textAnchor="middle" className="g-big">{num(pct)}{pct === null ? "" : "%"}</text>
    </svg>
  );
}

/** A rain gauge: funnel above a graduated glass. The scale grows with the rain, so it is printed beside the glass. */
export function RainStaff({ mm, label, note }: { mm: number | null; label: string; note: string }) {
  const top = [25, 50, 100, 200, 400, 800].find((t) => (mm ?? 0) <= t) ?? 800, neck = TOP + 40;
  const y = (v: number) => neck + (1 - Math.min(v, top) / top) * (TOP + H - neck);
  return (
    <svg viewBox={`0 0 126 ${VIEW}`} className="instrument" role="img" aria-label={label}>
      <title>{note}</title>
      <path d={`M10,${TOP}H84V${TOP + 6}L62,${neck - 8}V${TOP + H + 5}H32V${neck - 8}L10,${TOP + 6}Z`} className="g-case" />
      <rect x={36} y={neck - 4} width={22} height={TOP + H - neck + 4} className="g-glass" />
      {mm === null ? null : <Water x={36} width={22} y={y(mm)} />}
      {Array.from({ length: 26 }, (_, i) => <line key={i} x1={58} x2={58 - (i % 5 ? 5 : 11)} y1={y((top * i) / 25)} y2={y((top * i) / 25)} className="g-tick" />)}
      {[0, 1, 2, 3, 4, 5].map((i) => <text key={i} x={68} y={y((top * i) / 5) + 4}>{num((top * i) / 5)}</text>)}
    </svg>
  );
}

export function Instrument({ children, value, caption }: { children: ReactNode; value?: string; caption: ReactNode }) {
  return <figure>{children}<figcaption>{value ? <b>{value}</b> : null}{caption}</figcaption></figure>;
}
