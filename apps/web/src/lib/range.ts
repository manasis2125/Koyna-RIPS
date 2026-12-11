import { istToday } from "./format.js";

const DAY_MS = 86_400_000;

/** History windows. `all` is the API maximum (3660 days), not "since records began". */
export const RANGE_OPTIONS = [
  { key: "30", days: 30, label: "30 days" },
  { key: "120", days: 120, label: "120 days" },
  { key: "365", days: 365, label: "365 days" },
  { key: "all", days: 3660, label: "All (up to 10 years)" },
] as const;

export type RangeKey = (typeof RANGE_OPTIONS)[number]["key"];
export const DEFAULT_RANGE: RangeKey = "120";

export interface DayWindow { from: string; to: string }

export function parseRange(v: string | string[] | undefined | null): RangeKey {
  const s = Array.isArray(v) ? v[0] : v;
  return RANGE_OPTIONS.find((o) => o.key === s)?.key ?? DEFAULT_RANGE;
}

/** `to` = IST today, `from` = to − (N−1) days, matching the API's own default window. */
export function rangeWindow(key: RangeKey, now: Date): DayWindow {
  const days = RANGE_OPTIONS.find((o) => o.key === key)!.days;
  const to = istToday(now);
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  return { from, to };
}
