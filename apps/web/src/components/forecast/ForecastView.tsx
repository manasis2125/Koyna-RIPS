import { ProvenanceChip } from "@/components/data/ProvenanceChip";
import { FlagLine } from "@/components/Flags";
import { Unavailable } from "@/components/Unavailable";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Stat } from "@/components/ui/Stat";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ApiResult, DailyRow } from "@/lib/api";
import {
  flagNotices, FORECAST_TITLE, forecastRows, issuedFrom, staleInfo, staleText, WHAT_IF_NOTE, type ForecastResult, type LevelCell,
} from "@/lib/forecast";
import { DECIMALS, formatDay, formatIst, num } from "@/lib/format";
import { CWC_DAY_NOTE, DISCLAIMER_TEXT, DISCLAIMER_URL } from "@/lib/site";

function Level({ cell }: { cell: LevelCell }) {
  if (cell.kind === "none") return <span className="text-xs text-muted-foreground">{cell.note}</span>;
  return (
    <span className="tnum">
      {num(cell.level, DECIMALS.level)}
      {cell.aboveFrl ? <span className="ml-1.5 text-xs font-medium text-destructive">above FRL</span> : null}
    </span>
  );
}

function Now({ reservoir, frlM }: { reservoir: ApiResult<DailyRow | null>; frlM: number | null }) {
  if (!reservoir.ok) return <Unavailable error={reservoir.error} />;
  const r = reservoir.data;
  if (r === null) return <EmptyState title="No reservoir data yet" />;
  const notComputed = r.inflow_measured_cumecs === 0;
  const measured = notComputed ? null : r.inflow_measured_cumecs;
  const when = `CWC day ${formatDay(r.day)}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
      <Stat
        label="Level now" value={num(r.level_m, DECIMALS.level)} unit="m"
        provenance={<ProvenanceChip kind={r.level_m === null ? "missing" : "measured"} />}
        hint={`${when}${frlM === null ? "" : ` · full reservoir level (FRL) ${num(frlM, DECIMALS.level)} m`}`}
      />
      <Stat
        label="Inflow, CWC" value={num(measured, DECIMALS.flow)} unit="m³/s"
        provenance={<ProvenanceChip kind={measured === null ? "missing" : "measured"} />}
        hint={notComputed ? `${when}. CWC sent 0, which means not computed.` : when}
      />
      <Stat
        label="Inflow, our water balance" value={num(r.inflow_derived_cumecs, DECIMALS.flow)} unit="m³/s"
        provenance={<ProvenanceChip kind={r.inflow_derived_cumecs === null ? "missing" : "derived"} />}
        hint={<>{when}{(r.inflow_derived_flags ?? []).map((f) => <FlagLine key={f} flag={f} />)}</>}
      />
    </div>
  );
}

/** The public forecast page as a pure function of its two API results. Basic numbers only: no band, no skill. */
export function ForecastView({ forecast, reservoir, now }: { forecast: ForecastResult; reservoir: ApiResult<DailyRow | null>; now: Date }) {
  const data = forecast.ok ? forecast.data : null;
  const meta = forecast.ok ? forecast.meta : null;
  const stale = meta ? staleInfo(meta, now) : null;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{FORECAST_TITLE}</h1>
        {data && meta ? (
          <p className="text-sm text-muted-foreground">
            {issuedFrom(meta.issue_day)} · weather model run {formatIst(data.run.model_run_utc)} · computed{" "}
            {formatIst(data.run.issued_at)} · {data.run.pipeline_version}
          </p>
        ) : null}
      </div>

      <Banner variant="warn" title="Not an official warning">
        {DISCLAIMER_TEXT}{" "}
        <a className="underline underline-offset-2" href={meta?.authority.url ?? DISCLAIMER_URL} rel="noopener noreferrer">
          {meta?.authority.name ?? "CWC Flood Forecasting System"}
        </a>
      </Banner>
      {data && stale?.stale ? <Banner variant="danger" title={staleText(stale.ageDays)} /> : null}
      {data ? flagNotices(data.run.flags).map((n) => <Banner key={n} variant="info" title={n} />) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Inflow and level by day" subtitle={CWC_DAY_NOTE} actions={<ProvenanceChip kind="forecast" />}>
          {!forecast.ok ? (
            <EmptyState title="Forecast service unavailable"><p>{forecast.error}.</p></EmptyState>
          ) : data === null ? (
            <EmptyState title="No forecast has run yet" />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>CWC day</TableHead>
                    <TableHead className="text-right">Inflow (m³/s)</TableHead>
                    <TableHead className="text-right">Level, no release (m)</TableHead>
                    <TableHead className="text-right">Level, last release held (m)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {forecastRows(data).map((r) => (
                    <TableRow key={r.day}>
                      <TableCell>{formatDay(r.day)}</TableCell>
                      <TableCell className="tnum text-right">{num(r.inflow, DECIMALS.flow)}</TableCell>
                      <TableCell className="text-right"><Level cell={r.noRelease} /></TableCell>
                      <TableCell className="text-right"><Level cell={r.currentRelease} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="mt-4 text-xs leading-5 text-muted-foreground">{WHAT_IF_NOTE}</p>
            </>
          )}
        </Card>
        <Now reservoir={reservoir} frlM={meta?.frl_m ?? null} />
      </div>
    </div>
  );
}
