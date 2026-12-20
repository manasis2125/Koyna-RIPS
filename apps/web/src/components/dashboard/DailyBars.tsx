// no-literals: chart geometry
"use client";

import { Whisker, YGrid } from "@/components/dashboard/ChartParts";
import { useWidth } from "@/components/dashboard/useWidth";
import { niceTicks } from "@/lib/chart";
import { formatDay, formatDayTick, num } from "@/lib/format";
import type { DailyValue } from "@/lib/rain";
import { useState, type KeyboardEvent, type PointerEvent } from "react";

const L = 44, R = 8, TOP = 10, H = 236, FOOT = 26;
const WINDOWS = [{ label: "30 days", days: 30 }, { label: "Since June", days: Infinity }] as const;

/** Daily bars: solid for past days, outlined on the shaded part for forecast days. A day without a value has a short dash. */
export function DailyBars({ data, name, unit, pastKind, className, gapText }: {
  data: DailyValue[]; name: string; unit: string; pastKind: string; className: string; gapText: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const [ref, W] = useWidth<HTMLDivElement>(600);
  const past = data.filter((d) => !d.forecast);
  // a dry month says nothing on its own, so open on the whole season then
  const [win, setWin] = useState<number>(() => (data.slice(-WINDOWS[0].days).some((d) => d.value) ? WINDOWS[0] : WINDOWS[1]).days);
  const days = [...past.slice(Math.max(0, past.length - win)), ...data.filter((d) => d.forecast)];
  const n = days.length;
  const slot = (W - L - R) / n;
  const x = (i: number) => L + (i + 0.5) * slot;
  const ticks = niceTicks(0, Math.max(1, ...days.flatMap((d) => [d.value ?? 0, d.hi ?? 0])), 3);
  const y = (v: number) => TOP + (1 - v / ticks.at(-1)!) * (H - FOOT - TOP);
  const bar = Math.max(1, Math.min(22, slot - (slot > 5 ? 2 : 0.4)));
  const every = Math.max(1, Math.ceil(n / (W / 78)));
  const firstAhead = days.findIndex((d) => d.forecast);
  const d = at === null ? undefined : days[at];
  const clamp = (i: number) => Math.max(0, Math.min(n - 1, i));
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(clamp(Math.floor((((e.clientX - b.left) / b.width) * W - L) / slot)));
  };
  const key = (e: KeyboardEvent) => {
    const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!s) return;
    e.preventDefault();
    setAt((a) => clamp(a === null ? n - 1 : a + s));
  };
  return (
    <>
      <div className="pick" role="group" aria-label={`Period shown for ${name}`}>
        {WINDOWS.map((w) => <button key={w.label} type="button" aria-pressed={w.days === win} onClick={() => { setWin(w.days); setAt(null); }}>{w.label}</button>)}
      </div>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className={`chart ${className}`} role="img" tabIndex={0}
          aria-label={`${name} per day in ${unit}, ${formatDay(days[0]!.day)} to ${formatDay(days.at(-1)!.day)}. Use the left and right arrow keys to read each day.`}
          onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}
        >
          {firstAhead >= 0 ? <rect x={L + firstAhead * slot} y={TOP} width={W - R - L - firstAhead * slot} height={H - FOOT - TOP} className="forecast-band" /> : null}
          <YGrid ticks={ticks} y={y} left={L} right={W - R} digits={ticks[1]! % 1 ? 1 : 0} />
          {days.map((v, i) => {
            if (v.value === null) return <line key={v.day} data-gap={v.day} x1={x(i) - bar / 2} x2={x(i) + bar / 2} y1={y(0) - 3} y2={y(0) - 3} className="axis-zero" />;
            return (
              <g key={v.day}>
                <rect
                  x={x(i) - bar / 2} y={y(v.value)} width={bar} height={Math.max(0, y(0) - y(v.value))} fill="currentColor" fillOpacity={v.forecast ? 0.25 : 1}
                  stroke="currentColor" strokeWidth={v.forecast ? 1.5 : 0} strokeDasharray={v.forecast ? "3 2" : undefined}
                />
                {v.lo !== undefined && v.hi !== undefined ? <Whisker x={x(i)} y0={y(v.lo)} y1={y(v.hi)} className="text-foreground" /> : null}
              </g>
            );
          })}
          {days.map((v, i) => ((n - 1 - i) % every === 0 ? <text key={v.day} x={x(i)} y={H - 6} textAnchor={i === n - 1 ? "end" : "middle"}>{formatDayTick(v.day)}</text> : null))}
          {days.every((v) => !v.value) ? <text x={(L + W - R) / 2} y={H / 2} textAnchor="middle">{`No ${name.toLowerCase()} in this period`}</text> : null}
          {at !== null ? <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - FOOT} className="cursor-line" /> : null}
        </svg>
      </div>
      <p className="tip" aria-live="polite">
        {d ? (
          <>
            <b>{formatDay(d.day)}, {d.forecast ? "forecast" : pastKind}.</b> {d.value === null ? gapText : `${num(d.value, 1)} ${unit}`}
            {d.lo !== undefined && d.hi !== undefined ? `, range ${num(d.lo, 1)} to ${num(d.hi, 1)} ${unit}` : ""}
          </>
        ) : "Point at or touch the chart to read a day."}
      </p>
    </>
  );
}
