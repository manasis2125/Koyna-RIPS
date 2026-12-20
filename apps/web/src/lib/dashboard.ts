/**
 * Everything the public dashboard shows, worked out from the API rows. QC, gaps and the latest day come from
 * `buildOverview`; this adds the compact series sent to the browser and the figures per monsoon.
 */
import type { DailyRow } from "./api.js";
import { DECIMALS, daysBetween, formatDay, num } from "./format.js";
import type { CurvePoint, KoynaReference, OfficialEacPoint } from "./koyna.js";
import { buildOverview, seasonStart, storageAt, type Latest } from "./overview.js";
import { monsoon, unpack, type Day, type DayValue, type Series, type Values, type YearStats } from "./series.js";

export * from "./series.js";

export interface DashboardData {
  latest: Latest | null;
  series: Series;
  years: YearStats[];
  /** Level typos left off the charts, this season. */
  typos: DayValue[];
}

/** The first level may be this many days late and the season's stored water still be claimed. */
const START_SLACK_DAYS = 6;
/** Below this daily change (m) the level is called steady: CWC readings wobble by a centimetre or two. */
const STEADY_M = 0.02;
const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export function buildDashboard(
  rows: readonly DailyRow[], reference: KoynaReference, curve: readonly CurvePoint[], eac: readonly OfficialEacPoint[], today: string,
): DashboardData {
  const { latest, points, removedLevels } = buildOverview(rows.filter((r) => r.day <= today), reference, curve, eac);
  const start = points[0]?.date ?? today;
  const n = daysBetween(start, today) + 1;
  const flagNames = [...new Set(points.flatMap((p) => p.flags))];
  const flags: Record<number, number[]> = {};
  points.forEach((p, i) => { if (p.flags.length) flags[i] = p.flags.map((f) => flagNames.indexOf(f)); });
  const col = (f: (p: (typeof points)[number]) => number | null): Values =>
    Array.from({ length: n }, (_, i) => (points[i] ? f(points[i]) : null));
  const series: Series = {
    start, flagNames, flags,
    level: col((p) => p.level), inflow: col((p) => p.inflow), derived: col((p) => round2(p.backcalc ?? null)), release: col((p) => p.outflow),
  };
  const days = unpack(series);
  const season = seasonStart(today);
  return {
    latest, series, years: yearsOf(days, curve),
    typos: removedLevels.filter((r) => r.day >= season),
  };
}

const peak = (days: readonly Day[], pick: (d: Day) => number | null): DayValue | null =>
  days.reduce<DayValue | null>((best, d) => {
    const v = pick(d);
    return v !== null && (best === null || v > best.value) ? { day: d.day, value: v } : best;
  }, null);

export function yearStats(days: readonly Day[], year: number, curve: readonly CurvePoint[]): YearStats {
  const m = monsoon(days, year);
  const read = m.filter((d) => d.level !== null);
  const a = read[0], b = read.at(-1);
  const sa = a ? storageAt(curve, a.level!) : null, sb = b ? storageAt(curve, b.level!) : null;
  const whole = a !== undefined && b !== undefined && a !== b && daysBetween(`${year}-06-01`, a.day) <= START_SLACK_DAYS && sa !== null && sb !== null;
  return {
    year,
    peakInflow: peak(m, (d) => d.inflow), peakRelease: peak(m, (d) => d.release), peakLevel: peak(m, (d) => d.level),
    inflowDays: m.filter((d) => d.inflow !== null).length, releaseDays: m.filter((d) => d.release !== null).length,
    storedMcm: whole ? sb - sa : null, storedFrom: whole ? a.day : null, storedTo: whole ? b.day : null,
  };
}

/** Every monsoon from the first on record to the newest, newest first. A year with nothing stays in, empty. */
function yearsOf(days: readonly Day[], curve: readonly CurvePoint[]): YearStats[] {
  const inSeason = days.filter((d) => d.day.slice(5) >= "06-01" && d.day.slice(5) <= "10-31" && (d.level !== null || d.inflow !== null));
  if (inSeason.length === 0) return [];
  const first = Number(inSeason[0]!.day.slice(0, 4)), last = Number(inSeason.at(-1)!.day.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, i) => yearStats(days, last - i, curve));
}

export function parseYear(v: string | string[] | undefined, years: readonly number[]): number | null {
  return years.find((y) => String(y) === v) ?? years[0] ?? null;
}

/** Past tense and a date unless the level is current: an old level is never presented as today's. */
export function headline(l: Latest, current: boolean): string {
  const how = l.pctLive === null ? null : `${num(l.pctLive)}% full`;
  const level = `${num(l.levelM, DECIMALS.level)} m`;
  if (!current) return how ? `Koyna was ${how} on ${formatDay(l.day)}` : `Koyna stood at ${level} on ${formatDay(l.day)}`;
  if (!how) return `Koyna stands at ${level}`;
  const c = l.levelChangeM;
  if (c === null) return `Koyna is ${how}`;
  return `Koyna is ${how} and ${Math.abs(c) < STEADY_M ? "steady" : c > 0 ? "rising" : "falling"}`;
}
