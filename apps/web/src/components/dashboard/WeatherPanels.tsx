import { DailyBars } from "@/components/dashboard/DailyBars";
import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import type { ApiResult, EvaporationRow, RainRow } from "@/lib/api";
import type { ForecastRow } from "@/lib/forecast";
import { DECIMALS, formatDay, num } from "@/lib/format";
import { calendar, GAUGE_NOTE, mcmPerDayToCumecs, type DailyValue } from "@/lib/rain";

/** Past days plus the forecast days that come after them, so a day is never drawn twice. */
const withForecast = (past: DailyValue[], ahead: DailyValue[]): DailyValue[] =>
  [...past, ...ahead.filter((d) => d.value !== null && (past.length === 0 || d.day > past.at(-1)!.day))];

export function RainPanel({ rain, rows, today }: { rain: ApiResult<RainRow[]>; rows: readonly ForecastRow[]; today: string }) {
  const past = rain.ok ? calendar(rain.data.map((r) => ({ day: r.day, value: r.rain_mm })), today) : [];
  const data = withForecast(past, rows.map((r) => ({
    day: r.day, value: r.rain, forecast: true, ...(r.rainRange ? { lo: r.rainRange.p10, hi: r.rainRange.p90 } : {}),
  })));
  const read = past.filter((d) => d.value !== null);
  const total = read.reduce((s, d) => s + d.value!, 0);
  return (
    <section className="panel" id="rain" aria-labelledby="rain-h">
      <h2 id="rain-h">Rain</h2>
      <p className="lede">
        {read.length > 0
          ? <>{num(total)} mm at the dam since {formatDay(past[0]!.day)}, read on {read.length} of {past.length} days.</>
          : rain.ok ? "The dam gauge has sent no readings this season." : `The dam gauge record is not available (${rain.error}).`}
      </p>
      {data.length > 0 ? (
        <>
          <ul className="key">
            {past.length > 0 ? <li><ProvenanceMark kind="measured" text="Measured at the dam gauge" /></li> : null}
            {data.length > past.length ? <li><ProvenanceMark kind="forecast" text="Forecast, mean of the catchment" /></li> : null}
          </ul>
          <DailyBars data={data} name="Rain" unit="mm" pastKind="at the dam" className="text-rain" gapText="No reading." />
        </>
      ) : null}
      {rows.length > 0 && data.length === past.length ? <p className="note">The current forecast run carries no rain figures.</p> : null}
      <p className="note">
        Past and forecast bars are different things: one gauge at the dam ({GAUGE_NOTE}), then the average over the whole catchment.
        CWC publishes no other gauge for this catchment.
      </p>
    </section>
  );
}

export function EvaporationPanel({ evaporation, rows, today }: { evaporation: ApiResult<EvaporationRow[]>; rows: readonly ForecastRow[]; today: string }) {
  const past = evaporation.ok ? calendar(evaporation.data.map((r) => ({ day: r.day, value: r.evaporation_mm })), today) : [];
  const data = withForecast(past, rows.map((r) => ({ day: r.day, value: r.evaporation, forecast: true })));
  const last = evaporation.ok ? evaporation.data.filter((r) => r.evaporation_mcm !== null).at(-1) : undefined;
  return (
    <section className="panel" id="evaporation" aria-labelledby="evap-h">
      <h2 id="evap-h">Evaporation from the lake</h2>
      <p className="lede">
        {last
          ? <>About {num(last.evaporation_mcm, DECIMALS.tmc)} million m³ left the lake surface on {formatDay(last.day)}, as much as a steady flow of {num(mcmPerDayToCumecs(last.evaporation_mcm!), DECIMALS.flow)} m³/s.</>
          : evaporation.ok ? "Not worked out for this season yet." : `Not available yet (${evaporation.error}).`}
      </p>
      {data.length > 0 ? (
        <>
          <ul className="key">
            {past.length > 0 ? <li><ProvenanceMark kind="derived" text="Derived from weather data" /></li> : null}
            {data.length > past.length ? <li><ProvenanceMark kind="forecast" /></li> : null}
          </ul>
          <DailyBars data={data} name="Lake evaporation" unit="mm" pastKind="derived" className="text-evaporation" gapText="Not worked out." />
        </>
      ) : null}
      <p className="note">
        Not measured: no evaporation pan at this dam is public. Worked out with Penman’s formula from ECMWF weather over the lake.
        Probably too low from October to February, because heat stored in the water is left out.
      </p>
    </section>
  );
}
