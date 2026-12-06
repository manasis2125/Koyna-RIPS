/**
 * Client for the public CWC Flood Forecasting System (ffs.india-water.gov.in) data API.
 * Details and data-type codes: docs/SOURCE_CWC_FFS.md
 *
 * Notes
 * - The endpoint ignores paging; always filter by data type and (for daily jobs) by date.
 * - Records carry the data-entry operator's IP address. It is dropped here and never stored.
 * - Times are IST wall-clock strings without an offset (e.g. "2026-11-22T08:00:00").
 */

const BASE = "https://ffs.india-water.gov.in/iam/api/new-entry-data/specification/sorted";

export const KOYNA_STATION = "032-UKDPUNE";

export interface FfsRecord {
  /** IST wall-clock time, "YYYY-MM-DDTHH:mm:ss" */
  time: string;
  code: string;
  /** null when CWC reported the reading as empty */
  value: number | null;
  /** "validated" when the value comes from CWC's validated field, otherwise "raw" */
  qcFlag: "validated" | "raw";
}

interface RawRecord {
  id: { dataTime: string; datatypeCode: string; stationCode: string };
  dataValue: number | string | null;
  dataValidatedValue: number | string | null;
}

const expr = (fieldName: string, operator: string, value: string) =>
  ({ expression: { valueIsRelationField: false, fieldName, operator, value } });

export function buildUrl(stationCode: string, code: string, since?: string): string {
  let spec: object = { where: expr("id.stationCode", "eq", stationCode), and: expr("id.datatypeCode", "eq", code) };
  if (since) spec = { where: spec, and: expr("id.dataTime", "gte", since) };
  const sort = { sortOrderDtos: [{ sortDirection: "ASC", field: "id.dataTime" }] };
  return `${BASE}?sort-criteria=${encodeURIComponent(JSON.stringify(sort))}` +
    `&specification=${encodeURIComponent(JSON.stringify(spec))}`;
}

const TIME_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;

/**
 * Keep only the fields we use. The validated value wins when CWC has provided one.
 * Reported nulls are kept (value null); unparseable values and malformed times are skipped and counted.
 */
export function normaliseRecords(raw: unknown): { records: FfsRecord[]; skipped: number } {
  if (!Array.isArray(raw)) throw new Error("FFS: expected a JSON array");
  const records: FfsRecord[] = [];
  let skipped = 0;
  for (const r of raw as RawRecord[]) {
    const time = r?.id?.dataTime;
    const code = r?.id?.datatypeCode;
    if (typeof time !== "string" || !TIME_RE.test(time) || typeof code !== "string") { skipped++; continue; }
    const validated = r.dataValidatedValue ?? null;
    const picked = validated ?? r.dataValue ?? null;
    const qcFlag = validated !== null ? "validated" : "raw";
    if (picked === null) { records.push({ time, code, value: null, qcFlag }); continue; }
    const value = typeof picked === "number" ? picked : typeof picked === "string" && picked.trim() !== "" ? Number(picked) : NaN;
    if (!Number.isFinite(value)) { skipped++; continue; }
    records.push({ time, code, value, qcFlag });
  }
  return { records, skipped };
}

export async function fetchSeries(
  code: string,
  { stationCode = KOYNA_STATION, since, timeoutMs = 60_000 }: { stationCode?: string; since?: string; timeoutMs?: number } = {},
): Promise<{ records: FfsRecord[]; skipped: number }> {
  const res = await fetch(buildUrl(stationCode, code, since), {
    headers: { accept: "application/json", "class-name": "NewEntryDataDto", "user-agent": "koyna-rifs/0.1" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`FFS ${code}: HTTP ${res.status}`);
  return normaliseRecords(await res.json());
}
