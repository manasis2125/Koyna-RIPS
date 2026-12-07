import type { ApiResult, StatusRow } from "../lib/api.js";
import { formatIst } from "../lib/format.js";
import { freshness, FRESHNESS_TEXT, type Freshness } from "../lib/freshness.js";
import { Unavailable } from "./Unavailable.js";

const PILL: Record<Freshness, string> = {
  green: "border-fresh-green text-fresh-green",
  amber: "border-fresh-amber text-fresh-amber",
  red: "border-fresh-red text-fresh-red",
};
const DOT: Record<Freshness, string> = { green: "bg-fresh-green", amber: "bg-fresh-amber", red: "bg-fresh-red" };

const latestBy = (rows: StatusRow[], key: "newest_obs_time" | "last_finished_at") =>
  rows.reduce<StatusRow | null>((best, r) => {
    const v = r[key];
    if (v === null) return best;
    return best === null || Date.parse(v) > Date.parse(best[key]!) ? r : best;
  }, null);

export function FreshnessPill({ status, now }: { status: ApiResult<StatusRow[]>; now: Date }) {
  if (!status.ok) return <Unavailable error={status.error} />;
  const rows = status.data;
  const newest = latestBy(rows, "newest_obs_time")?.newest_obs_time ?? null;
  const checked = latestBy(rows, "last_finished_at");
  const level = rows.length === 0 ? "red" : freshness(newest, now);

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <span
        data-freshness={level}
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-medium ${PILL[level]}`}
      >
        <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${DOT[level]}`} />
        {FRESHNESS_TEXT[level]}
      </span>
      {rows.length === 0 ? (
        <span>No ingest has run yet</span>
      ) : (
        <>
          <span>
            <span className="text-muted">Last CWC reading </span>
            <span className="tabular-nums">{newest === null ? "none recorded" : formatIst(newest)}</span>
          </span>
          <span>
            <span className="text-muted">Last checked </span>
            {checked === null ? (
              <span>not finished yet</span>
            ) : (
              <span className="tabular-nums">
                {formatIst(checked.last_finished_at!)} ({checked.last_status ?? "status unknown"})
              </span>
            )}
          </span>
        </>
      )}
    </div>
  );
}
