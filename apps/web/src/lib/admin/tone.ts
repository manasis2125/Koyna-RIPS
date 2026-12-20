/** Status colours and limits of the admin dials. */
export type Tone = "ok" | "warn" | "bad" | "run" | "none";
export const TONE_COLOR: Record<Tone, string> = {
  ok: "var(--ok)", warn: "var(--tag)", bad: "var(--destructive)", run: "var(--data-inflow)", none: "var(--line-strong)",
};

/** `low`: small is good (age, errors). `high`: large is good (success, efficiency). */
export function limitTone(v: number | null, warn: number, bad: number, good: "low" | "high" = "low"): Tone {
  if (v === null) return "none";
  if (good === "low") return v >= bad ? "bad" : v >= warn ? "warn" : "ok";
  return v < bad ? "bad" : v < warn ? "warn" : "ok";
}
export const statusTone = (s: string): Tone => (s === "ok" ? "ok" : s === "failed" ? "bad" : s === "running" ? "run" : "none");

/** Dial limits. Ages are in hours; `bad` is when the process counts as overdue (the API uses the same hours). */
export const LIMITS = {
  ingestAge: { warn: 2, bad: 3, max: 6 }, forecastAge: { warn: 26, bad: 30, max: 48 },
  errorPct: { warn: 1, bad: 5, max: 10 }, connectionPct: { warn: 60, bad: 85, max: 100 },
  successPct: { warn: 95, bad: 80 }, cachePct: { warn: 95, bad: 80 }, answerMs: { warn: 500, bad: 1500, max: 3000 },
  /** Our own marks for NSE and KGE. */
  efficiency: { warn: 0.75, bad: 0.5 },
} as const;

const HOUR_MS = 3_600_000;
export const hoursSince = (t: string | null, now: string): number | null =>
  t === null ? null : Math.max(0, (Date.parse(now) - Date.parse(t)) / HOUR_MS);
export const pct = (part: number, whole: number): number | null => (whole > 0 ? (100 * part) / whole : null);
export function ageText(h: number | null): string {
  if (h === null) return "Never";
  if (h < 1) return `${Math.round(h * 60)} min`;
  return h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} days`;
}
/** Seconds between two times; a running step counts up to now. */
export const stepSeconds = (from: string, to: string | null, now: string): number =>
  Math.max(0, (Date.parse(to ?? now) - Date.parse(from)) / 1000);
/** Cell colour of the error matrix: blue when the forecast was low, orange when it was high, stronger when further off. */
export function errorShade(v: number | null, scale: number): string | undefined {
  if (v === null) return undefined;
  const p = Math.round(Math.min(1, Math.abs(v) / scale) * 55);
  return `color-mix(in srgb, ${v < 0 ? "var(--data-inflow)" : "var(--data-outflow)"} ${p}%, transparent)`;
}
