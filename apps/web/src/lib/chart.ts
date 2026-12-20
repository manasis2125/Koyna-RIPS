/** Pure chart helpers. Drawing sizes live in the chart components. */

/** Round ticks that enclose [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max > min ? max - min : 1;
  const raw = span / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw - 1e-12) ?? 10 * p;
  const out: number[] = [];
  const first = Math.floor(min / step + 1e-9);
  const last = Math.max(first + 1, Math.ceil((max > min ? max : min + span) / step - 1e-9));
  for (let i = first; i <= last; i++) out.push(Number((i * step).toFixed(6)));
  return out;
}

export type XY = readonly [number, number | null];

const r1 = (n: number) => Number(n.toFixed(1));

/** SVG path that lifts the pen over missing values: a gap is never bridged. */
export function linePath(pts: readonly XY[]): string {
  let d = "";
  let pen = false;
  for (const [x, y] of pts) {
    if (y === null) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${r1(x)},${r1(y)}`;
    pen = true;
  }
  return d;
}

/** Points with no neighbour on either side: a line would not show them, so they get a dot. */
export function lonePoints(pts: readonly XY[]): [number, number][] {
  return pts.filter((p, i) => p[1] !== null && pts[i - 1]?.[1] == null && pts[i + 1]?.[1] == null) as [number, number][];
}

/** Lower edges of the heatmap's inflow classes, m³/s. */
export const INFLOW_EDGES = [0, 100, 250, 500, 1000, 2000, 4000] as const;

export function inflowBin(v: number): number {
  let b = 0;
  INFLOW_EDGES.forEach((e, i) => { if (v >= e) b = i; });
  return b;
}
