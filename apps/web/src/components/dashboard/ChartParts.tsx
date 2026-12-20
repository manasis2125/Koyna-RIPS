// no-literals: chart geometry
import { linePath, lonePoints, type XY } from "@/lib/chart";
import { num } from "@/lib/format";

export function YGrid({ ticks, y, left, right, digits = 0 }: { ticks: number[]; y: (v: number) => number; left: number; right: number; digits?: number }) {
  return ticks.map((t) => (
    <g key={t}>
      <line x1={left} x2={right} y1={y(t)} y2={y(t)} className={t === 0 ? "axis-zero" : "axis-line"} />
      <text x={left - 8} y={y(t) + 4.5} textAnchor="end" className="axis-text">{num(t, digits)}</text>
    </g>
  ));
}

/** p10 to p90 of a forecast day. */
export function Whisker({ x, y0, y1, className }: { x: number; y0: number; y1: number; className: string }) {
  return <path d={`M${x},${y0}V${y1}M${x - 5},${y0}h10M${x - 5},${y1}h10`} className={className} stroke="currentColor" strokeWidth={2} fill="none" />;
}

/** One series. Gaps stay open; a reading with no neighbour shows as a dot. */
export function Line({ pts, className, width = 2.25, dash }: { pts: XY[]; className: string; width?: number; dash?: string }) {
  return (
    <g className={className}>
      <path d={linePath(pts)} fill="none" stroke="currentColor" strokeWidth={width} strokeDasharray={dash} strokeLinejoin="round" />
      {lonePoints(pts).map(([x, y]) => <circle key={x} cx={x} cy={y} r={width} fill="currentColor" />)}
    </g>
  );
}

/** Area between inflow and release, drawn only between days where both were read. */
export function HeldBack({ a, b }: { a: XY[]; b: XY[] }) {
  return a.slice(0, -1).map((p, i) => {
    const q = a[i + 1]!, r = b[i]!, s = b[i + 1]!;
    if (p[1] === null || q[1] === null || r[1] === null || s[1] === null) return null;
    return (
      <path
        key={i} d={`M${p[0]},${p[1]}L${q[0]},${q[1]}L${s[0]},${s[1]}L${r[0]},${r[1]}Z`}
        className={p[1] + q[1] <= r[1] + s[1] ? "text-inflow" : "text-outflow"} fill="currentColor" opacity={0.26}
      />
    );
  });
}
