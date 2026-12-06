import { cn } from "@/lib/cn";
import { day, num } from "@/lib/format";
import type { HydroPoint } from "./HydrographStack";

const MCM_PER_CUMEC_DAY = 86_400 / 1_000_000;

/**
 * Cumulative inflow minus cumulative outflow: the water the reservoir held back.
 *
 * This is the public story in one chart. It is honest about its own limits: days where either flow is
 * missing cannot advance the cumulative, so the caption reports coverage and the component refuses to
 * draw at all below 60 % coverage rather than implying a trend that the data does not support.
 */
export function AbsorptionRibbon({ points, className }: { points: HydroPoint[]; className?: string }) {
  const usable = points.filter((p) => p.inflow !== null && p.outflow !== null);
  const coverage = points.length === 0 ? 0 : usable.length / points.length;

  if (usable.length < 2 || coverage < 0.6) {
    return (
      <div className={cn("flex h-full flex-col justify-center rounded-[4px] border border-dashed border-line-strong/70 px-4 py-6", className)}>
        <p className="text-[13px] font-medium text-ink">Not enough inflow data</p>
        <p className="mt-1 max-w-[46ch] text-[12px] leading-5 text-ink-2">
          Net retention needs both inflow and outflow on the same day. Coverage in this period is{" "}
          <span className="font-mono">{num(coverage * 100, 0)}%</span>. CWC reports <span className="font-mono">FIN = 0</span> when inflow is
          not computed, which is treated as missing, not as a measured zero.
        </p>
      </div>
    );
  }

  const cumulative: { date: string; value: number }[] = [];
  let running = 0;
  for (const p of usable) {
    running += (p.inflow! - p.outflow!) * MCM_PER_CUMEC_DAY;
    cumulative.push({ date: p.date, value: running });
  }
  const total = running;

  const W = 560;
  const H = 220;
  const m = { top: 14, right: 12, bottom: 24, left: 44 };
  const innerW = W - m.left - m.right;
  const innerH = H - m.top - m.bottom;
  const lo = Math.min(0, ...cumulative.map((c) => c.value));
  const hi = Math.max(0, ...cumulative.map((c) => c.value));
  const span = hi - lo || 1;
  const x = (i: number) => m.left + (i / (cumulative.length - 1)) * innerW;
  const y = (v: number) => m.top + innerH - ((v - lo) / span) * innerH;

  const line = cumulative.map((c, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(c.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(cumulative.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = [lo, lo + span / 2, hi];

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <div className="tnum font-mono text-[2rem] leading-none">{num(total, 0)}</div>
          <div className="mt-1 text-[11px] tracking-[0.06em] text-ink-3 uppercase">MCM net retained</div>
        </div>
        <div className="text-right text-[11px] leading-4 text-ink-3">
          since {day(cumulative[0]!.date)}
          <br />
          {num(coverage * 100, 0)}% day coverage
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={`Cumulative net retention, ${num(total, 0)} million cubic metres since ${day(cumulative[0]!.date)}.`}>
        <defs>
          <clipPath id="absorption-positive">
            <rect x={0} y={0} width={W} height={y(0)} />
          </clipPath>
          <clipPath id="absorption-negative">
            <rect x={0} y={y(0)} width={W} height={H - y(0)} />
          </clipPath>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
            <text x={m.left - 6} y={y(t) + 3} textAnchor="end" className="tnum fill-ink-3 text-[9px]">
              {num(t, 0)}
            </text>
          </g>
        ))}

        <path d={area} fill="var(--data-inflow)" opacity={0.18} clipPath="url(#absorption-positive)" />
        <path d={area} fill="var(--data-outflow)" opacity={0.18} clipPath="url(#absorption-negative)" />
        <path d={line} fill="none" stroke="var(--data-inflow)" strokeWidth={2} strokeLinejoin="round" />

        <line x1={m.left} x2={m.left + innerW} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
        <text x={m.left} y={H - 6} className="fill-ink-3 text-[9px]">
          {day(cumulative[0]!.date)}
        </text>
        <text x={m.left + innerW} y={H - 6} textAnchor="end" className="fill-ink-3 text-[9px]">
          {day(cumulative.at(-1)!.date)}
        </text>
      </svg>
    </div>
  );
}
