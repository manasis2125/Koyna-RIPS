// no-literals: drawing sizes of the dials; every figure comes in as a prop
"use client";

import { Gauge, GaugeArc, GaugeHub, GaugeNeedle, GaugeText, GaugeTickLabels, GaugeTicks, GaugeTooltip, GaugeTrack, GaugeValue, GaugeZones } from "@/components/gauge";
import { limitTone, TONE_COLOR, type Tone } from "@/lib/admin/tone";

const SPRING = { type: "spring", visualDuration: 0.5, bounce: 0.1 } as const;
const MUTED = "var(--muted-foreground)";
const TRACK = "var(--border)";
const inside = (v: number, max: number, min = 0) => Math.min(max, Math.max(min, v));

/** Small half dial with a needle: green to the first limit, amber to the second, red after it. No value, no needle. */
export function NeedleDial({ value, max, warn, bad, label }: { value: number | null; max: number; warn: number; bad: number; label: string }) {
  const zones = [{ to: warn, color: TONE_COLOR.ok }, { to: bad, color: TONE_COLOR.warn }, { to: max, color: TONE_COLOR.bad }];
  return (
    <Gauge value={inside(value ?? 0, max)} min={0} max={max} startAngle={90} endAngle={270} radius={200} padding={24} transition={SPRING} aria-label={label} className="w-full">
      <GaugeTrack width={30} color={TRACK} opacity={1} cap="butt" />
      {value === null ? null : <><GaugeZones zones={zones} width={30} /><GaugeNeedle style="pointer" width={20} length={0.8} color="var(--foreground)" /><GaugeHub radius={17} color="var(--foreground)" /></>}
    </Gauge>
  );
}

/** Large dial with a scale: a share of 100 where more is better. */
export function ShareDial({ value, label, warn, bad }: { value: number | null; label: string; warn: number; bad: number }) {
  const tone = limitTone(value, warn, bad, "high");
  return (
    <Gauge value={value ?? 0} min={0} max={100} startAngle={40} endAngle={320} radius={200} padding={16} transition={SPRING} aria-label={label} className="w-full">
      <GaugeTrack width={28} color={TRACK} opacity={1} cap="butt" />
      {value === null ? null : <GaugeArc width={28} color={TONE_COLOR[tone]} cap="butt" />}
      <GaugeTicks count={50} length={6} width={2} offset={-32} color={MUTED} opacity={0.5} />
      <GaugeTicks count={10} length={13} width={3} offset={-32} color="var(--foreground)" />
      <GaugeTickLabels count={5} offset={-66} fontSize={21} color={MUTED} decimals={0} />
      {value === null
        ? <GaugeText y={-8} fontSize={76} color={MUTED}>—</GaugeText>
        : <GaugeValue y={-8} fontSize={76} color="var(--foreground)" weight="semibold" decimals={0} />}
      <GaugeText y={50} fontSize={22} color={MUTED}>{label}</GaugeText>
    </Gauge>
  );
}

/** Ring with one figure in it. `text` replaces the number, e.g. "1.2 s" for a ring that shows a share of time. */
export function RingDial({ value, min = 0, max, text, label, tone, hint, decimals = 0 }: {
  value: number | null; min?: number; max: number; text?: string; label: string; tone: Tone; hint?: string; decimals?: number;
}) {
  return (
    <Gauge value={inside(value ?? min, max, min)} min={min} max={max} startAngle={40} endAngle={320} radius={200} padding={16} transition={SPRING} aria-label={label} className="w-full">
      <GaugeTrack width={30} color={TRACK} opacity={1} cap="butt" />
      {value === null ? null : <GaugeArc width={30} color={TONE_COLOR[tone]} cap="butt" />}
      <GaugeText y={-4} fontSize={64} color={value === null ? MUTED : "var(--foreground)"} weight="semibold">{text ?? (value === null ? "—" : value.toFixed(decimals))}</GaugeText>
      {hint ? <GaugeTooltip position="center">{hint}</GaugeTooltip> : null}
    </Gauge>
  );
}

/** Two figures per hour: all requests as an area, errors on top in red. */
export function HoursChart({ hours, label }: { hours: { hour: string; requests: number; errors: number }[]; label: string }) {
  const w = 720, h = 80, max = Math.max(1, ...hours.map((x) => x.requests)), step = w / Math.max(1, hours.length - 1);
  const line = hours.map((x, i) => `${(i * step).toFixed(1)},${(h - (x.requests / max) * (h - 4)).toFixed(1)}`);
  const tall = (x: { errors: number }) => Math.max(4, (x.errors / max) * (h - 4));
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-20 w-full" role="img" aria-label={label}>
      <polygon points={`0,${h} ${line.join(" ")} ${w},${h}`} fill="var(--data-inflow)" opacity={0.18} />
      <polyline points={line.join(" ")} fill="none" stroke="var(--data-inflow)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      {hours.map((x, i) => x.errors > 0 ? <rect key={x.hour} x={i * step - 4} width={8} y={h - tall(x)} height={tall(x)} fill="var(--destructive)" /> : null)}
    </svg>
  );
}
