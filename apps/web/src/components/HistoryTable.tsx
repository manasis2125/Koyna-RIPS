import type { DailyRow } from "../lib/api.js";
import { flagsPresent } from "../lib/flags.js";
import { DECIMALS, formatDay, formatNumber } from "../lib/format.js";
import { FlagGlossary, FlagToken } from "./Flags.js";

/** Every row the API returned for the range, newest first. Flags are shown, never filtered, and explained below. */
export function HistoryTable({ rows }: { rows: DailyRow[] }) {
  const sorted = [...rows].sort((a, b) => (a.day < b.day ? 1 : -1));
  return (
    <div className="flex flex-col gap-3">
      <details className="rounded-sm border border-rule">
        <summary className="cursor-pointer px-4 py-2 text-sm font-medium">
          Table: <span className="tabular-nums">{rows.length}</span> CWC days
        </summary>
        <div className="max-h-[480px] overflow-auto">
          <table className="w-full border-collapse text-right text-xs tabular-nums">
            <thead className="sticky top-0 bg-wash text-muted">
              <tr>
                <th scope="col" className="px-2 py-1 text-left font-medium">CWC day</th>
                <th scope="col" className="px-2 py-1 font-medium">Level m<br /><span className="font-normal">measured</span></th>
                <th scope="col" className="px-2 py-1 font-medium">Storage MCM<br /><span className="font-normal">measured</span></th>
                <th scope="col" className="px-2 py-1 font-medium">Inflow m³/s (FIN)<br /><span className="font-normal">measured</span></th>
                <th scope="col" className="px-2 py-1 font-medium">Inflow m³/s<br /><span className="font-normal">derived</span></th>
                <th scope="col" className="px-2 py-1 font-medium">Outflow m³/s<br /><span className="font-normal">measured</span></th>
                <th scope="col" className="px-2 py-1 text-left font-medium">Derived flags</th>
                <th scope="col" className="px-2 py-1 text-left font-medium">QC</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.day} className="border-t border-rule">
                  <th scope="row" className="px-2 py-1 text-left font-normal">{formatDay(r.day)}</th>
                  <td className="px-2 py-1">{formatNumber(r.level_m, DECIMALS.level)}</td>
                  <td className="px-2 py-1">{formatNumber(r.storage_mcm, DECIMALS.storage)}</td>
                  <td className="px-2 py-1">{formatNumber(r.inflow_measured_cumecs, DECIMALS.flow)}</td>
                  <td className="px-2 py-1">{formatNumber(r.inflow_derived_cumecs, DECIMALS.flow)}</td>
                  <td className="px-2 py-1">{formatNumber(r.outflow_cumecs, DECIMALS.flow)}</td>
                  <td className="px-2 py-1 text-left">
                    {(r.inflow_derived_flags ?? []).map((f, i) => (
                      <span key={f}>
                        {i > 0 ? ", " : null}
                        <FlagToken flag={f} />
                      </span>
                    ))}
                  </td>
                  <td className="px-2 py-1 text-left text-muted">{r.qc_flag ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <FlagGlossary flags={flagsPresent(rows)} />
    </div>
  );
}
