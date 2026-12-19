/**
 * Formatting rules.
 *
 * Dates in this project are usually *calendar days* (the CWC day, 08:00–08:00 IST) stored as
 * `YYYY-MM-DD`, not instants. Those are formatted in UTC so a day never shifts. Real instants
 * (ingest time, forecast issue time) are formatted in IST and labelled.
 */

const DAY = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const DAY_SHORT = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const INSTANT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Kolkata",
});

export function num(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function signed(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const s = num(Math.abs(value), digits);
  if (Math.abs(value) < 10 ** -digits / 2) return s;
  return `${value > 0 ? "+" : "−"}${s}`;
}

export function day(iso: string): string {
  return DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

export function dayShort(iso: string): string {
  return DAY_SHORT.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

export function month(iso: string): string {
  return MONTH.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

/** IST timestamp with an explicit label, e.g. "06 Dec 2026, 11:42 IST". */
export function instant(iso: string): string {
  return `${INSTANT.format(new Date(iso))} IST`;
}

export function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

/** Age of the newest observation in whole days, using the latest observation date as "now". */
export function ageDays(lastObservation: string | null, now: Date = new Date()): number | null {
  if (!lastObservation) return null;
  const today = now.toISOString().slice(0, 10);
  return Math.max(0, daysBetween(lastObservation, today));
}

export function formatAge(days: number | null): string {
  if (days === null) return "no data";
  if (days === 0) return "today";
  if (days === 1) return "1 day old";
  if (days < 60) return `${days} days old`;
  const months = Math.round(days / 30);
  return `${months} months old`;
}

/** "2,270" → used for storage and volumes. */
export type VolumeUnit = "MCM" | "TMC";
export const MCM_PER_TMC = 28.3168466;

export function parseVolumeUnit(raw: string | undefined): VolumeUnit {
  return raw?.toUpperCase() === "TMC" ? "TMC" : "MCM";
}

export function convertMcm(valueMcm: number | null | undefined, unit: VolumeUnit): number | null {
  if (valueMcm === null || valueMcm === undefined || !Number.isFinite(valueMcm)) return null;
  return unit === "TMC" ? valueMcm / MCM_PER_TMC : valueMcm;
}

export function vol(valueMcm: number | null | undefined, unit: VolumeUnit, digits?: number): string {
  const converted = convertMcm(valueMcm, unit);
  const d = digits ?? (unit === "TMC" ? 2 : 0);
  return `${num(converted, d)} ${unit}`;
}

export function mcm(value: number | null | undefined, digits = 0): string {
  return `${num(value, digits)} MCM`;
}

export function cumecs(value: number | null | undefined, digits = 0): string {
  return `${num(value, digits)} m³/s`;
}

export function mm(value: number | null | undefined, digits = 1): string {
  return `${num(value, digits)} mm`;
}
