/** Geometry and path building for the hand-made SVG history chart. Pure, so it can be unit-tested. */

const DAY_MS = 86_400_000;

export const CHART = {
  width: 760,
  panelHeight: 170,
  panelGap: 44,
  margin: { top: 14, right: 16, bottom: 30, left: 60 },
  yTicks: 4,
  xTicks: 6,
  tickLength: 4,
  labelGap: 6,
  markerRadius: 2.5,
  dotRadius: 1.75,
  lineWidth: 1.5,
  derivedDash: "5 3",
  legendSwatch: 22,
  legendHeight: 10,
  legendMid: 5,
  legendCenterX: 11,
  axisLabelRotate: -90,
} as const;

/** One entry per calendar day; days without a row get `row: null` so they draw as gaps. */
export function denseSeries<R extends { day: string }>(rows: R[], from: string, to: string): Array<{ day: string; row: R | null }> {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: Array<{ day: string; row: R | null }> = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, row: byDay.get(day) ?? null });
  }
  return out;
}

/** SVG path; a null ends the current segment and the next value starts a new one (never zero, never bridged). */
export function linePath(values: Array<number | null>, x: (i: number) => number, y: (v: number) => number): string {
  const parts: string[] = [];
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { pen = false; return; }
    parts.push(`${pen ? "L" : "M"}${round(x(i))},${round(y(v))}`);
    pen = true;
  });
  return parts.join(" ");
}

/** Indices of values with no non-null neighbour: a path segment of one point is invisible, so these get a dot. */
export function isolatedIndices(values: Array<number | null>): number[] {
  const has = (i: number) => i >= 0 && i < values.length && values[i] !== null;
  return values.flatMap((v, i) => (v !== null && !has(i - 1) && !has(i + 1) ? [i] : []));
}

export function extent(values: Array<number | null>): [number, number] | null {
  const xs = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return xs.length === 0 ? null : [Math.min(...xs), Math.max(...xs)];
}

/**
 * Spans at or below this, relative to the values' size, are float noise (derived inflow can come back as
 * twins ~1e-12 apart), so they are drawn as a flat line. TICK_ABS_EPS matches the 6-decimal tick rounding:
 * a smaller step would round to repeated ticks.
 */
const TICK_REL_EPS = 1e-9;
const TICK_ABS_EPS = 1e-5;

/** Round tick values spanning [min, max]. Always a short finite list, whatever the input. */
export function niceTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min > max) [min, max] = [max, min];
  const n = Math.max(1, Math.floor(count));
  const span = max - min;
  if (span <= Math.max(TICK_REL_EPS * Math.max(1, Math.abs(min), Math.abs(max)), TICK_ABS_EPS)) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  // step >= span / n, so n + 2 ticks always reach max; the bound only guards against float surprises.
  for (let k = 0; k <= n + 2; k++) {
    const t = round(start + k * step, 6);
    ticks.push(t);
    if (t >= max) break;
  }
  return ticks;
}

/** Decimals needed to print every tick exactly: the decimals of the step itself (2.5 needs one, 0.25 two). */
export function tickDecimals(ticks: number[]): number {
  if (ticks.length < 2) return 0;
  const step = round(Math.abs(ticks[1]! - ticks[0]!), 6);
  for (let d = 0; d < 6; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 6;
}

export function scale(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  return (v) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));
}

/** Evenly spaced index positions for date ticks. */
export function xTickIndices(n: number, count: number): number[] {
  if (n <= 0) return [];
  if (n <= count) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: count }, (_, k) => Math.round((k * (n - 1)) / (count - 1)));
}

function round(v: number, d = 1): number {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

export interface Panel {
  top: number;
  bottom: number;
  mid: number;
  ticks: Array<{ value: number; y: number; label: string }>;
  y: (v: number) => number;
}

/** Fixed frame: two stacked panels sharing one x axis. */
export function chartFrame() {
  const { width, panelHeight, panelGap, margin } = CHART;
  const top1 = margin.top;
  const top2 = top1 + panelHeight + panelGap;
  const height = top2 + panelHeight + margin.bottom;
  return {
    width,
    height,
    left: margin.left,
    right: width - margin.right,
    tops: [top1, top2] as const,
    centerX: (margin.left + width - margin.right) / 2,
    panelMidOffset: panelHeight / 2,
    tickLabelX: margin.left - CHART.tickLength - CHART.labelGap,
    axisLabelX: CHART.labelGap,
  };
}

/** Y scale and ticks for one panel from all values drawn in it. Null when there is nothing to draw. */
export function buildPanel(values: Array<number | null>, top: number): Panel | null {
  const ext = extent(values);
  if (!ext) return null;
  const ticks = niceTicks(ext[0], ext[1], CHART.yTicks);
  const bottom = top + CHART.panelHeight;
  const y = scale(ticks[0]!, ticks.at(-1)!, bottom, top);
  const dec = tickDecimals(ticks);
  return {
    top,
    bottom,
    mid: (top + bottom) / 2,
    ticks: ticks.map((value) => ({ value, y: y(value), label: value.toFixed(dec) })),
    y,
  };
}

/** X position of day index i across the plot width. */
export function xScale(n: number, left: number, right: number): (i: number) => number {
  return n <= 1 ? () => (left + right) / 2 : scale(0, n - 1, left, right);
}
