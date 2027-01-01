/** Hourly CWC FFS ingest, and the starts of the forecast and the health check, run from the Worker `scheduled` handler. */
import type { ReservoirCurves } from "@koyna/hydrology";
import { ingestFfs, stepLog, windowStart, type Db, type Fetcher, type IngestCounts } from "@koyna/ingest";

/**
 * Re-fetch the last 10 IST days (CWC revises recent values) and recompute derived inflow over the same window.
 * Passing both `since` and `curves` is what retries a failed recompute and refreshes revised days.
 */
export async function runScheduledIngest(
  db: Db,
  curves: ReservoirCurves,
  now: Date,
  fetcher: Fetcher,
): Promise<{ status: string; counts: IngestCounts }> {
  const r = await ingestFfs(db, { since: windowStart(now, 10), curves, now, fetcher, steps: stepLog(db, "ingest") });
  return { status: r.status, counts: r.counts };
}

/**
 * Hourly runs that also start the forecast workflow. GitHub starts its own schedule 5 to 11 hours late (December 2026);
 * a start asked for by the Worker begins at once. 08: the 00 UTC weather run is out (about 07:50 UTC at the latest).
 * 11: its ensemble is out too (about 10:50 UTC), so the range follows. 12: a second chance for both. A run that finds
 * its work done skips.
 */
export const FORECAST_START_HOURS_UTC = [8, 11, 12];

/**
 * Hourly runs that also start the health check (scripts/health-check.ts): 08:50, 14:50, 18:50 and 02:50 IST. 09: today's
 * forecast must be there. 13: its range too.
 */
export const HEALTH_CHECK_HOURS_UTC = [3, 9, 13, 21];

/** Starts a GitHub workflow in the given hours. Throws when GitHub refuses. */
export async function startIfDue(
  scheduledAt: Date,
  hoursUtc: number[],
  start: (() => Promise<void>) | undefined,
): Promise<"not_due" | "not_connected" | "started"> {
  if (!hoursUtc.includes(scheduledAt.getUTCHours())) return "not_due";
  if (!start) return "not_connected";
  await start();
  return "started";
}
