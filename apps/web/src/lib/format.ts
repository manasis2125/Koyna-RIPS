import { MCM_PER_TMC } from "@koyna/hydrology";

const IST_OFFSET_MS = 5.5 * 3_600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Display precision per quantity. CWC reports level to cm; flows and storage to 0.1. */
export const DECIMALS = { level: 2, storage: 1, tmc: 2, flow: 1 } as const;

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
