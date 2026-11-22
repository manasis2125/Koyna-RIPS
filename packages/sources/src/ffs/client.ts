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
  value: number;
}

interface RawRecord {
  id: { dataTime: string; datatypeCode: string; stationCode: string };
  dataValue: number | null;
  dataValidatedValue: number | null;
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

/** Keep only the fields we use; prefer the validated value when CWC has provided one. */
export function normaliseRecords(raw: unknown): FfsRecord[] {
  if (!Array.isArray(raw)) throw new Error("FFS: expected a JSON array");
  const out: FfsRecord[] = [];
  for (const r of raw as RawRecord[]) {
    const value = r.dataValidatedValue ?? r.dataValue;
    if (value === null || value === undefined || !Number.isFinite(Number(value))) continue;
    out.push({ time: r.id.dataTime, code: r.id.datatypeCode, value: Number(value) });
  }
  return out;
}

export async function fetchSeries(
  code: string,
  { stationCode = KOYNA_STATION, since, timeoutMs = 60_000 }: { stationCode?: string; since?: string; timeoutMs?: number } = {},
): Promise<FfsRecord[]> {
  const res = await fetch(buildUrl(stationCode, code, since), {
    headers: { accept: "application/json", "class-name": "NewEntryDataDto", "user-agent": "koyna-rifs/0.1" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`FFS ${code}: HTTP ${res.status}`);
  return normaliseRecords(await res.json());
}
