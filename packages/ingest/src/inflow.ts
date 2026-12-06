/**
 * Derived inflow (water balance wb-1.0): I = ΔS/Δt + Q_out, from the measured daily level and outflow.
 * Missing data stays missing (null + flag); negative inflow is kept and flagged, never clipped.
 */
import { backCalculateInflow, qcDaily, type DailyRow, type ReservoirCurves } from "@koyna/hydrology";
import type { Db } from "./db.js";

export const METHOD_VERSION = "wb-1.0";
const CURVE_LABEL = "koyna_reservoir_curve.csv (mass-consistent)";

export interface DerivedInflow {
  day: string;
  inflowCumecs: number | null;
  flags: string[];
  inputs: { levelM: number | null; outflowCumecs: number | null; curve: string };
}

/** One entry per input day except the first (it has no ΔS). Rows must be sorted by date. QC-removed values count as missing. */
export function computeInflow(rows: DailyRow[], curves: ReservoirCurves): DerivedInflow[] {
  const { rows: clean } = qcDaily(rows, curves.consistent);
  const complete = clean.filter((r) => r.levelM !== null && r.outflowCumecs !== null);
  const results = new Map(
    backCalculateInflow(
      complete.map((r) => ({ time: `${r.date}T08:00:00+05:30`, levelM: r.levelM!, outflowCumecs: r.outflowCumecs! })),
      curves,
      { expectedIntervalHours: 24 },
    ).map((r) => [r.time.slice(0, 10), r]),
  );
  const levelByDay = new Map(clean.map((r) => [r.date, r.levelM]));
  const nextDay = (d: string): string => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + 1);
    return t.toISOString().slice(0, 10);
  };
  return clean.slice(1).map((r) => {
    const inputs = { levelM: r.levelM, outflowCumecs: r.outflowCumecs, curve: CURVE_LABEL };
    const flags: string[] = [];
    if (r.levelM === null) flags.push("level_missing");
    if (r.outflowCumecs === null) flags.push("outflow_missing");
    // Provisional: the spike check needs the next day's level; without it this value may still be revised by QC.
    if (levelByDay.get(nextDay(r.date)) == null) flags.push("provisional");
    if (r.levelM === null || r.outflowCumecs === null) return { day: r.date, inflowCumecs: null, flags, inputs };
    const res = results.get(r.date)!;
    const f: string[] = [...res.flags, ...flags];
    // Every null carries a reason: a complete day with no earlier complete day in the input has no ΔS.
    if (res.inflowCumecs === null && res.flags.length === 0) f.push("no_prior_day");
    return { day: r.date, inflowCumecs: res.inflowCumecs, flags: f, inputs };
  });
}

const shiftDay = (day: string, delta: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};

interface ViewRow { day: string; level_m: number | null; outflow_cumecs: number | null }

export const SELECT_DAILY_SQL = `
select day::text as day, level_m, outflow_cumecs
  from api.reservoir_daily
 where day between $1::date and $2::date
 order by day`;

export const UPSERT_INFLOW_SQL = `
insert into der.inflow (day, method_version, inflow_cumecs, flags, inputs, computed_at)
select t.day, $2::text, t.inflow,
       array(select jsonb_array_elements_text(t.flags)),
       t.inputs, now()
  from unnest($1::date[], $3::float8[], $4::jsonb[], $5::jsonb[]) as t(day, inflow, flags, inputs)
on conflict (day, method_version) do update
   set inflow_cumecs = excluded.inflow_cumecs, flags = excluded.flags, inputs = excluded.inputs, computed_at = now()
 where der.inflow.inflow_cumecs is distinct from excluded.inflow_cumecs
    or der.inflow.flags is distinct from excluded.flags
    or der.inflow.inputs is distinct from excluded.inputs
returning day`;

/** Days of context read before `from`, so the spike check and ΔS work at the window edge. */
export const CONTEXT_DAYS = 3;

/**
 * Recompute the derived inflow over [from, to] (YYYY-MM-DD) and upsert it. Reads CONTEXT_DAYS extra days before
 * `from` and one after `to` (the spike check needs both neighbours) for context only; results are written only for days inside [from, to]. Returns rows written.
 */
export async function recomputeInflow(db: Db, from: string, to: string, curves: ReservoirCurves): Promise<number> {
  const res = await db.query<ViewRow>(SELECT_DAILY_SQL, [shiftDay(from, -CONTEXT_DAYS), shiftDay(to, 1)]);
  const rows: DailyRow[] = res.rows.map((r) => ({
    date: String(r.day).slice(0, 10),
    levelM: r.level_m === null ? null : Number(r.level_m),
    storageMcm: null,
    inflowCumecs: null,
    outflowCumecs: r.outflow_cumecs === null ? null : Number(r.outflow_cumecs),
    rainMm: null,
  }));
  const out = computeInflow(rows, curves).filter((d) => d.day >= from && d.day <= to);
  if (out.length === 0) return 0;
  const written = await db.query(UPSERT_INFLOW_SQL, [
    out.map((d) => d.day),
    METHOD_VERSION,
    out.map((d) => d.inflowCumecs),
    out.map((d) => JSON.stringify(d.flags)),
    out.map((d) => JSON.stringify(d.inputs)),
  ]);
  return written.rows.length;
}
