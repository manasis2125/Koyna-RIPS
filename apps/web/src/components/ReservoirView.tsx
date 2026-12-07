import type { ApiResult, DailyRow, Meta, StatusRow } from "../lib/api.js";
import { DECIMALS, formatIst, formatNumber, mcmToTmc } from "../lib/format.js";
import { FRESH_AMBER_HOURS, FRESH_GREEN_HOURS } from "../lib/freshness.js";
import { RANGE_OPTIONS, type DayWindow, type RangeKey } from "../lib/range.js";
import { CWC_DAY_NOTE, SITE_TITLE, SOURCE_FALLBACK, STATION_LINE } from "../lib/site.js";
import { Disclaimer } from "./Disclaimer.js";
import { FreshnessPill } from "./FreshnessPill.js";
import { HistoryChart } from "./HistoryChart.js";
import { HistoryTable } from "./HistoryTable.js";
import { Unavailable } from "./Unavailable.js";
import { ValueCard } from "./ValueCard.js";

export interface ReservoirViewProps {
  latest: ApiResult<DailyRow | null>;
  status: ApiResult<StatusRow[]>;
  daily: ApiResult<DailyRow[]>;
  range: RangeKey;
  window: DayWindow;
  now: Date;
}

const label = (meta: Meta, field: string, fallback: string) => meta.labels[field] ?? fallback;

function Now({ latest }: { latest: ApiResult<DailyRow | null> }) {
  if (!latest.ok) return <Unavailable error={latest.error} />;
  const r = latest.data;
  if (r === null) {
    return <p className="rounded-sm border border-rule bg-wash px-4 py-3 text-sm">No reservoir data yet.</p>;
  }
  const m = latest.meta;
  const flags = r.inflow_derived_flags ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <ValueCard
          title="Reservoir level"
          label={label(m, "level_m", "measured")}
          values={[{ value: formatNumber(r.level_m, DECIMALS.level), unit: "m" }]}
          day={r.day}
          qc={r.qc_flag}
        />
        <ValueCard
          title="Gross storage"
          label={label(m, "storage_mcm", "measured")}
          values={[
            { value: formatNumber(r.storage_mcm, DECIMALS.storage), unit: "MCM" },
            { value: formatNumber(mcmToTmc(r.storage_mcm), DECIMALS.tmc), unit: "TMC" },
          ]}
          day={r.day}
          qc={r.qc_flag}
        >
          <p className="text-xs text-muted">TMC is a unit conversion of the measured CWC storage.</p>
        </ValueCard>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ValueCard
          title="Inflow — CWC (FIN)"
          label={label(m, "inflow_measured_cumecs", "measured")}
          values={[{ value: formatNumber(r.inflow_measured_cumecs, DECIMALS.flow), unit: "m³/s" }]}
          day={r.day}
          qc={r.qc_flag}
        />
        <ValueCard
          title="Inflow — derived (ours)"
          label={label(m, "inflow_derived_cumecs", "derived")}
          values={[{ value: formatNumber(r.inflow_derived_cumecs, DECIMALS.flow), unit: "m³/s" }]}
          day={r.day}
          qc={r.qc_flag}
        >
          <p className="text-xs text-muted">Water balance, method {r.method_version ?? m.method_version}</p>
          {flags.map((f) => (
            <p key={f} className="text-xs font-medium text-fresh-red">flag: {f}</p>
          ))}
        </ValueCard>
      </div>
      <p className="text-sm text-muted">{m.note}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <ValueCard
          title="Outflow — CWC"
          label={label(m, "outflow_cumecs", "measured")}
          values={[{ value: formatNumber(r.outflow_cumecs, DECIMALS.flow), unit: "m³/s" }]}
          day={r.day}
          qc={r.qc_flag}
        />
      </div>
    </div>
  );
}

function History({ daily, range, window }: { daily: ApiResult<DailyRow[]>; range: RangeKey; window: DayWindow }) {
  return (
    <section className="flex flex-col gap-4" aria-labelledby="history">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="history" className="text-lg font-semibold">History</h2>
        <nav aria-label="History range" className="flex flex-wrap gap-1 text-sm">
          {RANGE_OPTIONS.map((o) => (
            <a
              key={o.key}
              href={`?range=${o.key}`}
              aria-current={o.key === range ? "page" : undefined}
              className={
                o.key === range
                  ? "rounded-sm border border-accent bg-accent px-2 py-0.5 text-white"
                  : "rounded-sm border border-rule px-2 py-0.5 text-accent hover:border-accent"
              }
            >
              {o.label}
            </a>
          ))}
        </nav>
      </div>
      {!daily.ok ? (
        <Unavailable error={daily.error} />
      ) : daily.data.length === 0 ? (
        <p className="rounded-sm border border-rule bg-wash px-4 py-3 text-sm">No reservoir data in this range.</p>
      ) : (
        <>
          <HistoryChart rows={daily.data} window={window} methodVersion={daily.meta.method_version} />
          <HistoryTable rows={daily.data} />
        </>
      )}
      {daily.ok ? (
        <p className="text-sm">
          <a className="text-accent underline underline-offset-2" href={`/data.csv?range=${range}`}>
            Download CSV
          </a>
          <span className="text-muted"> — exactly the API rows for this range</span>
        </p>
      ) : null}
    </section>
  );
}

/** The whole "reservoir now" page as a pure function of the three API results. */
export function ReservoirView({ latest, status, daily, range, window, now }: ReservoirViewProps) {
  const meta = latest.ok ? latest.meta : daily.ok ? daily.meta : status.ok ? status.meta : null;
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-8 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-1 border-b border-ink pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">{SITE_TITLE}</h1>
        <p className="text-sm text-muted">{STATION_LINE}</p>
      </header>
      <main className="flex flex-col gap-8">
        <section aria-label="Data freshness">
          <FreshnessPill status={status} now={now} />
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="now">
          <h2 id="now" className="text-lg font-semibold">Latest CWC day</h2>
          <Now latest={latest} />
        </section>
        <History daily={daily} range={range} window={window} />
      </main>
      <footer className="flex flex-col gap-3 border-t border-rule pt-4 text-xs text-muted">
        <Disclaimer />
        <p>
          Data source: {meta?.source ?? SOURCE_FALLBACK} (Central Water Commission Flood Forecasting System). Derived
          inflow method version: {meta?.method_version ?? "unavailable"}. {CWC_DAY_NOTE}
        </p>
        <p>
          Freshness is the age of the newest CWC reading: current under {FRESH_GREEN_HOURS} h, delayed under{" "}
          {FRESH_AMBER_HOURS} h, stale otherwise. Page rendered {formatIst(now.toISOString())}.
        </p>
      </footer>
    </div>
  );
}
