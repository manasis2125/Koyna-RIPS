/** Hourly CWC FFS ingest, run from the Worker `scheduled` handler. */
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
