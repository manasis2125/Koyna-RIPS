/** The daily series the charts draw, and the calendar windows they use. Runs in the browser: keep it free of server imports. */
import { addDays, daysBetween } from "./format.js";

export type Values = (number | null)[];

/** Column arrays from `start`, one entry per calendar day: a tenth of the size of one object per day. */
export interface Series {
  start: string;
  level: Values;
  /** CWC FIN; 0 means "not computed" and is null here. */
  inflow: Values;
  derived: Values;
  release: Values;
  flagNames: string[];
  /** Day index to indexes in `flagNames`; days without flags are left out. */
  flags: Record<number, number[]>;
}

export interface Day {
  day: string;
  level: number | null;
  inflow: number | null;
  derived: number | null;
  release: number | null;
  flags: string[];
}

export interface DayValue { day: string; value: number }

export interface YearStats {
  year: number;
  peakInflow: DayValue | null;
  peakRelease: DayValue | null;
  peakLevel: DayValue | null;
  inflowDays: number;
  releaseDays: number;
  /** Storage at the last level minus the first, June to October (derived). Null unless read from the season's start. */
  storedMcm: number | null;
  storedFrom: string | null;
  storedTo: string | null;
}

/** 1 June to 31 October. */
export const MONSOON_DAYS = 153;
/** 1 June to 31 December, the span of the level comparison. */
export const COMPARE_DAYS = 214;
export const MONTH_TICKS = [
  { label: "Jun", index: 0 }, { label: "Jul", index: 30 }, { label: "Aug", index: 61 }, { label: "Sep", index: 92 },
  { label: "Oct", index: 122 }, { label: "Nov", index: 153 }, { label: "Dec", index: 183 },
] as const;
export const SENT_DAYS = 30;

export const NOW_WINDOWS = [
  { key: "14", days: 14, label: "14 days" },
  { key: "30", days: 30, label: "30 days" },
  { key: "90", days: 90, label: "90 days" },
  { key: "season", days: null, label: "Since June" },
] as const;
export type NowWindow = (typeof NOW_WINDOWS)[number]["key"];
export const DEFAULT_NOW: NowWindow = "30";

export function unpack(s: Series): Day[] {
  return s.level.map((level, i) => ({
    day: addDays(s.start, i), level, inflow: s.inflow[i]!, derived: s.derived[i]!, release: s.release[i]!,
    flags: (s.flags[i] ?? []).map((k) => s.flagNames[k]!),
  }));
}

/** `count` days from 1 June of `year`; days outside the record are empty, not dropped. */
export function fromJune(days: readonly Day[], year: number, count: number): Day[] {
  const first = `${year}-06-01`;
  const offset = days[0] ? daysBetween(days[0].day, first) : 0;
  return Array.from({ length: count }, (_, i) =>
    days[offset + i] ?? { day: addDays(first, i), level: null, inflow: null, derived: null, release: null, flags: [] });
}
export const monsoon = (days: readonly Day[], year: number): Day[] => fromJune(days, year, MONSOON_DAYS);
