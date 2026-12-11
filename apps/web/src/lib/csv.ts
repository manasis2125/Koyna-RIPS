import { DAILY_COLUMNS, type DailyRow } from "./api.js";
import type { DayWindow } from "./range.js";

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.join(";") : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The API rows exactly as returned: header = row keys in API order, null = empty cell, arrays joined with `;`. */
export function toCsv(rows: DailyRow[]): string {
  const keys = rows.length > 0 ? Object.keys(rows[0]!) : [...DAILY_COLUMNS];
  const lines = [keys.join(","), ...rows.map((r) => keys.map((k) => cell((r as unknown as Record<string, unknown>)[k])).join(","))];
  return lines.join("\r\n") + "\r\n";
}

export function csvFilename(w: DayWindow): string {
  return `koyna-reservoir-daily_${w.from}_${w.to}.csv`;
}
