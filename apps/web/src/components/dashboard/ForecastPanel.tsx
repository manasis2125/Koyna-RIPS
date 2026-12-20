import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import { flagNotices, forecastRows, NO_RANGE_NOTE, RANGE_NOTE, rangeText, staleInfo, staleText, WHAT_IF_NOTE, type ForecastResult, type ForecastRow, type LevelCell, type Range } from "@/lib/forecast";
import { DECIMALS, formatIst, formatWeekday, num } from "@/lib/format";
import { DISCLAIMER_TEXT, DISCLAIMER_URL, FORECAST_DAY_HEAD, HRES } from "@/lib/site";
import type { ReactNode } from "react";

/** Rows fit to show: none when the call failed, no run exists, or the run is older than the API's own limit. */
export function usableForecast(f: ForecastResult, now: Date): ForecastRow[] {
  return f.ok && f.data && !staleInfo(f.meta, now).stale ? forecastRows(f.data) : [];
}

const value = (c: LevelCell) => (c.kind === "value" ? c.level : null);
export const heldLevel = (r: ForecastRow) => value(r.currentRelease);
export const noReleaseLevel = (r: ForecastRow) => value(r.noRelease);

function Level({ cell }: { cell: LevelCell }) {
  if (cell.kind === "none") return <small>{cell.note}</small>;
  return <>{num(cell.level, DECIMALS.level)}{cell.aboveFrl ? <small className="alarm">above full level</small> : null}</>;
}

function WithRange({ value: v, range, digits }: { value: number | null; range: Range | null; digits: number }) {
  const spread = rangeText(range, digits);
  return <>{num(v, digits)}{spread ? <small>{spread}</small> : null}</>;
}

function Warning({ url, name }: { url: string; name: string }) {
  return <p className="note"><strong>{DISCLAIMER_TEXT}</strong> <a href={url} rel="noopener noreferrer">{name}</a></p>;
}

function body(f: ForecastResult, now: Date): ReactNode {
  if (!f.ok) return <p role="status">The forecast service did not answer ({f.error}), so no forecast is shown.</p>;
  if (f.data === null) return <p>No forecast has run yet.</p>;
  const age = staleInfo(f.meta, now);
  if (age.stale) return <p>{staleText(age.ageDays)} It is not shown. A new one appears when the next run finishes.</p>;
  const rows = forecastRows(f.data);
  const rain = rows.some((r) => r.rain !== null);
  return (
    <>
      <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="fc-h">
        <table className="data">
          <thead><tr><th scope="col">{FORECAST_DAY_HEAD}</th>{rain ? <th scope="col">Rain, mm</th> : null}<th scope="col">Inflow, m³/s</th><th scope="col">Level, same release, m</th><th scope="col">Level, no release, m</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row">{formatWeekday(r.day)}</th>
                {rain ? <td><WithRange value={r.rain} range={r.rainRange} digits={DECIMALS.rain} /></td> : null}
                <td><WithRange value={r.inflow} range={r.inflowRange} digits={DECIMALS.flow} /></td>
                <td><Level cell={r.currentRelease} /></td><td><Level cell={r.noRelease} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {flagNotices(f.data.run.flags).map((n) => <p key={n} className="note"><strong>{n}</strong></p>)}
      <p className="note">{rows.some((r) => r.inflowRange !== null) ? RANGE_NOTE : NO_RANGE_NOTE}</p>
      <p className="note">{WHAT_IF_NOTE}</p>
    </>
  );
}

export function ForecastPanel({ forecast, now }: { forecast: ForecastResult; now: Date }) {
  const rows = usableForecast(forecast, now);
  return (
    <section className="panel" id="forecast" aria-labelledby="fc-h">
      <h2 id="fc-h">{rows.length > 0 ? `${rows.length}-day forecast` : "Forecast"}</h2>
      {rows.length > 0 ? <p className="lede"><ProvenanceMark kind="forecast" text="Forecast by our model" /></p> : null}
      {body(forecast, now)}
      <Warning url={forecast.ok ? forecast.meta.authority.url : DISCLAIMER_URL} name={forecast.ok ? forecast.meta.authority.name : "CWC Flood Forecasting System"} />
      {forecast.ok && forecast.data ? (
        <p className="note">Rain from ECMWF{forecast.data.run.model === HRES.model ? HRES.text : ""}, run {formatIst(forecast.data.run.model_run_utc)}. Inflow from our GR4J model, computed {formatIst(forecast.data.run.issued_at)} ({forecast.data.run.pipeline_version}).</p>
      ) : null}
    </section>
  );
}
