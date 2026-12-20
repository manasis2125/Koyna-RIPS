import { MCM_PER_TMC } from "@koyna/hydrology";

const IST_OFFSET_MS = 5.5 * 3_600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Display precision per quantity. CWC reports level to cm; flows and storage to 0.1. */
export const DECIMALS = { level: 2, storage: 1, tmc: 2, flow: 1, rain: 1 } as const;

/** Placeholder for a missing value. Missing stays missing: never shown as zero. */
export const MISSING = "—";

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO timestamp → `DD Mon YYYY, HH:mm IST`. Unparseable input is returned as-is so nothing is invented. */
export function formatIst(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t + IST_OFFSET_MS);
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} IST`;
}

/** `YYYY-MM-DD` (a CWC day) → `DD Mon YYYY`. */
export function formatDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** `YYYY-MM-DD` → `DD Mon YY` for compact axis ticks. */
export function formatDayShort(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return `${m[3]} ${MONTHS[Number(m[2]) - 1]} ${m[1]!.slice(2)}`;
}

export function formatNumber(v: number | null, decimals: number): string {
  return v === null || !Number.isFinite(v) ? MISSING : v.toFixed(decimals);
}

/** Unit conversion of a measured storage; stays labelled measured. */
export function mcmToTmc(mcm: number | null): number | null {
  return mcm === null ? null : mcm / MCM_PER_TMC;
}

/** The current calendar date in IST as `YYYY-MM-DD`. */
export function istToday(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/* ---- Display helpers for the dashboard. Missing stays "—". ---- */

const grouped = (digits: number) =>
  new Intl.NumberFormat("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Number with Indian digit grouping; negative values keep their sign (never clipped). */
export function num(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  const s = grouped(digits).format(Math.abs(value));
  return value < 0 && Number(value.toFixed(digits)) !== 0 ? `−${s}` : s;
}

/** Like `num`, with an explicit plus sign for increases. */
export function signed(value: number | null | undefined, digits = 0): string {
  const s = num(value, digits);
  return value !== null && value !== undefined && Number(value.toFixed(digits)) > 0 ? `+${s}` : s;
}

export function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** `YYYY-MM-DD` → `D Mon` for axis ticks and dates whose year is already on screen. */
export function formatDayTick(day: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : day;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function formatWeekday(day: string): string {
  return `${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${formatDayTick(day)}`;
}

/** Storage in words the public uses, with TMC because that is how Maharashtra reports dams. */
export function storageText(mcm: number | null): string {
  return mcm === null ? MISSING : `${num(mcm)} million m³ (${num(mcmToTmc(mcm), 1)} TMC)`;
}
