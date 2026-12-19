/** Client for the CWC relay (apps/relay), used where CWC refuses direct connections (Cloudflare Workers). */
import type { FfsRecord } from "./client.js";

const isRecord = (r: unknown): r is FfsRecord => {
  const x = r as Partial<FfsRecord> | null;
  return typeof x === "object" && x !== null && typeof x.time === "string" && typeof x.code === "string" &&
    (x.value === null || Number.isFinite(x.value)) && (x.qcFlag === "validated" || x.qcFlag === "raw");
};

/**
 * A drop-in for `fetchSeries` that goes through the relay. Missing settings fail each code instead of falling back
 * to a direct call, so the ingest run is stored as failed and the cause shows on the status page.
 */
export function relayFetcher(relayUrl: string | undefined, secret: string | undefined, fetchImpl: typeof fetch = fetch) {
  return async (
    code: string,
    { since, timeoutMs = 60_000 }: { since?: string; timeoutMs?: number } = {},
  ): Promise<{ records: FfsRecord[]; skipped: number }> => {
    if (!relayUrl || !secret) throw new Error("relay not configured");
    const url = new URL("/ffs", relayUrl);
    url.searchParams.set("code", code);
    if (since) url.searchParams.set("since", since);
    const res = await fetchImpl(url.href, {
      headers: { accept: "application/json", authorization: `Bearer ${secret}` },
      // The relay never redirects; a redirect would be a login or parking page.
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await res.json().catch(() => null)) as { records?: unknown; skipped?: unknown; error?: unknown } | null;
    if (!res.ok) {
      const why = typeof body?.error === "string" ? ` (${body.error.slice(0, 80)})` : "";
      throw new Error(`relay HTTP ${res.status}${why}`);
    }
    if (!Array.isArray(body?.records) || !body.records.every(isRecord) || typeof body.skipped !== "number") {
      throw new Error("relay: unexpected reply");
    }
    return { records: body.records, skipped: body.skipped };
  };
}
