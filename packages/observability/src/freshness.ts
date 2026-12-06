/**
 * Data-freshness classification.
 *
 * The platform's public promise is that a number is either current or clearly marked as not current.
 * One rule, used by the API (`/api/metrics`), the alerting rules and the UI's freshness pill, so the
 * banner and the pager can never disagree.
 *
 * Thresholds are in seconds. Daily CWC data legitimately lags ~1 day; 36 h is "stale", 72 h is
 * "critical" (two missed daily cycles). Override per dataset when a source has a different cadence.
 */

export type Freshness = "fresh" | "stale" | "critical" | "unknown";

export const STALE_AFTER_S = 36 * 3600;
export const CRITICAL_AFTER_S = 72 * 3600;

export interface FreshnessOptions {
  staleAfterS?: number;
  criticalAfterS?: number;
}

export function classifyFreshness(ageSeconds: number | null, options: FreshnessOptions = {}): Freshness {
  if (ageSeconds === null || !Number.isFinite(ageSeconds)) return "unknown";
  const stale = options.staleAfterS ?? STALE_AFTER_S;
  const critical = options.criticalAfterS ?? CRITICAL_AFTER_S;
  if (critical <= stale) throw new Error("criticalAfterS must be greater than staleAfterS");
  if (ageSeconds < 0) return "fresh"; // clock skew between the writer and the reader is not staleness
  if (ageSeconds >= critical) return "critical";
  if (ageSeconds >= stale) return "stale";
  return "fresh";
}

/** Whole seconds between an ISO timestamp and `now`. Returns null for missing or unparseable input. */
export function ageSeconds(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / 1000;
}
