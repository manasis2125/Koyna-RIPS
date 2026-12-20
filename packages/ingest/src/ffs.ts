/**
 * CWC FFS ingest core: fetch each code, store only readings that are new or changed
 * (obs.reading is append-only; the newest stored row per key is the current value).
 */
import { FFS_INGEST_CODES, KOYNA_STATION, fetchSeries, type FfsRecord } from "@koyna/sources";
import type { ReservoirCurves } from "@koyna/hydrology";
import type { Db } from "./db.js";
import type { StepLog } from "./steps.js";
import { recomputeInflow } from "./inflow.js";

export type Fetcher = (
  code: string,
  opts: { since?: string; timeoutMs?: number },
) => Promise<{ records: FfsRecord[]; skipped: number }>;

export interface IngestCounts {
  fetched: number;
  inserted: number;
  unchanged: number;
  skipped: number;
  days: string[];
  /** Set by the derived-inflow step, not by this module. */
  derived?: number;
}

export interface IngestResult {
  runId: number;
  status: "ok" | "failed";
  counts: IngestCounts;
  errors: string[];
}

// IPC and MPM have no unit here: CWC does not document them, so the stored unit stays null until it is verified.
const UNITS: Record<string, string> = { HHS: "m", STR: "MCM", FIN: "m3/s", FOL: "m3/s", FOU: "m3/s", MPS: "mm", HHT: "m", BAT: "V" };
const IST_MS = 5.5 * 3600_000;

/** CWC times are IST wall clock without an offset. */
export const toIsoIst = (time: string): string => `${time}+05:30`;

/** IST wall-clock midnight of (IST today - days), as YYYY-MM-DDT00:00:00. */
export function windowStart(now: Date, days: number): string {
  const ist = new Date(now.getTime() + IST_MS);
  ist.setUTCDate(ist.getUTCDate() - days);
  return `${ist.toISOString().slice(0, 10)}T00:00:00`;
}

const istDate = (t: unknown): string => new Date(new Date(t as string | Date).getTime() + IST_MS).toISOString().slice(0, 10);

/** One atomic statement per code (so no explicit transaction, safe on a pool). Dedupe the batch (last occurrence wins), compare with the newest stored row, insert if absent or different. */
export const INSERT_IF_CHANGED_SQL = `
insert into obs.reading (station_id, code, obs_time, value, unit, qc_flag, source_ref)
select $4::text, $5::text, b.obs_time, b.value, $6::text, b.qc_flag, $7::text
  from (
    select distinct on (obs_time) obs_time, value, qc_flag
      from unnest($1::timestamptz[], $2::float8[], $3::text[]) with ordinality as t(obs_time, value, qc_flag, ord)
     order by obs_time, ord desc
  ) b
  left join lateral (
    select true as present, r.value, r.qc_flag
      from obs.reading r
     where r.station_id = $4::text and r.code = $5::text and r.obs_time = b.obs_time
     order by r.ingested_at desc
     limit 1
  ) s on true
 where s.present is null
    or b.value is distinct from s.value
    or b.qc_flag is distinct from s.qc_flag
returning obs_time`;

/** Any scheme://… URL (http, https, postgres, postgresql, …): connection strings carry credentials. */
const URL_RE = /[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/** Log-safe error label: pg/network messages can carry hosts, IPs or role names, so logs get only a code or class name. */
export function safeErrorTag(e: unknown): string {
  if (typeof e === "object" && e !== null) {
    const x = e as { code?: unknown; name?: unknown };
    // A code or name is normally a short token; URLs are still stripped in case a library puts one there.
    if (typeof x.code === "string" && x.code) return x.code.replace(URL_RE, "[url]").slice(0, 64);
    if (typeof x.name === "string" && x.name) return x.name.replace(URL_RE, "[url]").slice(0, 64);
  }
  return "Error";
}

/** Error text for storage: URLs of any scheme removed (query strings, connection strings), capped at 300 characters. */
export function safeMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(URL_RE, "[url]").slice(0, 300);
}

/**
 * Ingest every code once. Overlapping runs may store a duplicate unchanged row; that is harmless because the
 * newest row wins. The hourly cron plus a manually started backfill keep runs from overlapping in practice.
 */
export async function ingestFfs(
  db: Db,
  opts: { since?: string; codes?: string[]; fetcher?: Fetcher; timeoutMs?: number; curves?: ReservoirCurves; now?: Date; source?: string; steps?: StepLog } = {},
): Promise<IngestResult> {
  const codes = opts.codes ?? FFS_INGEST_CODES;
  const fetcher: Fetcher = opts.fetcher ?? ((code, o) => fetchSeries(code, o));
  const run = await db.query<{ id: number | string }>(
    "insert into ops.ingest_run (source, status) values ($1, 'running') returning id",
    [opts.source ?? "cwc-ffs"],
  );
  const runId = Number(run.rows[0]!.id);
  const counts: IngestCounts = { fetched: 0, inserted: 0, unchanged: 0, skipped: 0, days: [] };
  const errors: string[] = [];
  const days = new Set<string>();

  for (const code of codes) {
    await opts.steps?.begin(`CWC ${code}`, runId);
    try {
      const fetched = await fetcher(code, { since: opts.since, timeoutMs: opts.timeoutMs });
      // Never store a reading under a code it does not carry.
      const records = fetched.records.filter((r) => r.code === code);
      const mismatched = fetched.records.length - records.length;
      // Same (time) twice in one response: keep the last occurrence in input order.
      const byTime = new Map<string, FfsRecord>();
      for (const r of records) byTime.set(r.time, r);
      const batch = [...byTime.values()];
      let inserted: unknown[] = [];
      if (batch.length > 0) {
        const res = await db.query<{ obs_time: unknown }>(INSERT_IF_CHANGED_SQL, [
          batch.map((r) => toIsoIst(r.time)),
          batch.map((r) => r.value),
          batch.map((r) => r.qcFlag),
          KOYNA_STATION,
          code,
          UNITS[code] ?? null,
          `cwc-ffs:${code}`,
        ]);
        inserted = res.rows.map((x) => x.obs_time);
      }
      counts.fetched += fetched.records.length;
      counts.skipped += fetched.skipped + mismatched;
      counts.inserted += inserted.length;
      counts.unchanged += batch.length - inserted.length;
      for (const t of inserted) days.add(istDate(t));
      await opts.steps?.end("ok", { fetched: fetched.records.length, new: inserted.length });
    } catch (e) {
      errors.push(`${code}: ${safeMessage(e)}`);
      await opts.steps?.end("failed", undefined, safeMessage(e));
    }
  }

  counts.days = [...days].sort();
  // Recompute a range every run (even with nothing new) so a failed recompute is retried and a revised level refreshes the next day.
  const from = opts.since ? opts.since.slice(0, 10) : counts.days[0];
  if (opts.curves && from) {
    const to = new Date((opts.now ?? new Date()).getTime() + IST_MS).toISOString().slice(0, 10);
    await opts.steps?.begin("Derive inflow", runId);
    try {
      if (from <= to) counts.derived = await recomputeInflow(db, from, to, opts.curves);
      await opts.steps?.end("ok", { from, to });
    } catch (e) {
      errors.push(`inflow: ${safeMessage(e)}`);
      await opts.steps?.end("failed", undefined, safeMessage(e));
    }
  }
  const status = errors.length > 0 ? "failed" : "ok";
  try {
    await db.query(
    "update ops.ingest_run set finished_at = now(), rows = $2, status = $3, error = $4, counts = $5::jsonb where id = $1",
    [runId, counts.inserted, status, errors.length ? errors.join("; ") : null, JSON.stringify(counts)],
    );
  } catch (e) {
    throw new Error(`ingest run ${runId} could not be closed (${safeMessage(e)}); run errors: ${errors.join("; ") || "none"}`);
  }
  return { runId, status, counts, errors };
}
