import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ForecastView, HomeView, LakeView, RainView, RiversView, YearsView } from "../src/components/dashboard/Dashboard.js";
import { SiteFooter } from "../src/components/layout/SiteFooter.js";
import type { ApiResult, DailyRow, EvaporationRow, RainRow } from "../src/lib/api.js";
import map from "../src/data/map.json" with { type: "json" };
import { explainFlag } from "../src/lib/flags.js";
import { checkForecast, flagNotices, forecastRows, staleInfo, type ForecastData, type ForecastResult } from "../src/lib/forecast.js";
import { down, meta as resMeta, rows } from "./fixtures.js";

const meta = {
  disclaimer: "Public forecast, not an official warning",
  authority: { name: "CWC Flood Forecasting System", url: "https://ffs.india-water.gov.in/" },
  issue_day: "2026-12-05", stale: false, stale_rule: "age_days = today (IST) - issue_day; stale when > 1",
  frl_m: 659.43, frl_source: "x",
};
const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"];
const steps = (levels: number[], above: number[] = []) =>
  levels.map((level_m, i) => ({ cwc_day: days[i]!, lead_day: i, level_m, flags: above.includes(i) ? ["above_frl"] : [] }));
const fc: ForecastData = {
  run: { model: "ecmwf_ifs025", model_run_utc: "2026-12-05T00:00:00.000Z", issued_at: "2026-12-05T09:00:00.000Z", pipeline_version: "fc-1.0", flags: [], current_release_cumecs: 52.4 },
  inflow: days.map((cwc_day, lead_day) => ({ cwc_day, lead_day, det: [1.1, 1.2, 1.3, 1.4][lead_day]! })),
  level: { no_spill: steps([657.3, 657.31, 657.32, 657.33]), current_release: steps([657.25, 657.2, 657.15, 657.11]) },
  level_unavailable_reason: null,
};
const res = (data: unknown, m: unknown = meta) => checkForecast({ ok: true, data, meta: m } as ApiResult<unknown>);
const now = new Date("2026-12-05T12:00:00.000Z");
const rain: ApiResult<RainRow[]> = { ok: true, meta: resMeta, data: [{ day: "2026-12-02", rain_mm: 12.4 }, { day: "2026-12-04", rain_mm: 0 }] };
const evaporation: ApiResult<EvaporationRow[]> = { ok: true, meta: resMeta, data: [{ day: "2026-12-04", evaporation_mm: 5.1, evaporation_mcm: 0.432 }, { day: "2026-12-05", evaporation_mm: 5.3, evaporation_mcm: null }] };
/** Every page of the site, one after the other: a figure has to be right wherever it is shown. */
const VIEWS = [HomeView, RainView, RiversView, LakeView, ForecastView, YearsView];
const page = (data: DailyRow[] | null, forecast: ForecastResult = res(fc), at = now, year?: string, weather: { rain: ApiResult<RainRow[]>; evaporation: ApiResult<EvaporationRow[]> } = { rain, evaporation }) =>
  VIEWS.map((View) => renderToStaticMarkup(<View {...weather} daily={data ? { ok: true, data, meta: resMeta } : down} forecast={forecast} year={year} now={at} />)).join("\n");
const text = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const forecastMarks = (html: string) => html.split("data-forecast=").length - 1;

describe("dashboard page", () => {
  it("shows the newest values with their kind, source day and note", () => {
    const t = text(page(rows));
    assert.match(t, /Koyna is 9\d% full/);
    assert.match(t, /657\.29 m measured/);
    assert.match(t, /Coming in 18\.3 m³\/s measured/);
    assert.match(t, /CWC reading of 05 Dec 2026, 08:00 IST/);
    assert.match(t, /Level on 9 Dec 657\.11 m forecast If the last release continues/);
    assert.match(t, /net of the western powerhouse draw/);
    assert.match(t, /Flagged days are kept and shown, not hidden/);
    assert.doesNotMatch(t, /NaN|undefined|Infinity/);
  });

  it("an old level is told in the past tense with its age", () => {
    const t = text(page(rows, res(fc), new Date("2026-12-12T12:00:00Z")));
    assert.match(t, /no new level since 05 Dec 2026\. The figures below are 7 days old/);
    assert.match(t, /Koyna was \d+% full on 05 Dec 2026/);
    assert.doesNotMatch(t, /Koyna is/);
    assert.doesNotMatch(text(page(rows)), /no new level since/);
  });

  it("a failed history call shows no reservoir numbers but keeps the forecast", () => {
    const t = text(page(null));
    assert.match(t, /API unreachable/);
    assert.match(t, /657\.11/);
    const h = page(null, down, now, undefined, { rain: down, evaporation: down });
    assert.doesNotMatch(text(h.replace(/<section class="[^"]*" (id="(map|lake)"|aria-labelledby="units-h")[\s\S]*?<\/section>/g, "")), /\d\.\d/); // the map and the lake curves come from our own files
  });

  it("a failed forecast call keeps the reservoir", () => {
    const h = page(rows, down);
    assert.match(text(h), /657\.29/);
    assert.match(text(h), /forecast service did not answer/);
    assert.match(text(h), /Forecast level — missing/);
    assert.equal(forecastMarks(h), 0);
  });

  it("no rows: no numbers", () => {
    assert.match(text(page([])), /No reservoir data yet/);
  });

  it("FIN = 0 is never a measured zero; a negative balance keeps its sign", () => {
    const t = text(page([{ ...rows[2]!, inflow_measured_cumecs: 0 }]));
    assert.match(t, /Coming in −7\.3 m³\/s derived CWC did not compute one\. Below zero means/);
    const none = text(page([{ ...rows[2]!, inflow_measured_cumecs: 0, inflow_derived_cumecs: null, outflow_cumecs: null, inflow_derived_flags: ["outflow_missing"] }]));
    assert.match(none, /Coming in — missing/);
    assert.match(none, /Not reported by CWC for this day/);
    assert.ok(none.includes(explainFlag("outflow_missing").text));
  });

  it("flagged derived values are marked on the chart", () => {
    assert.match(page(rows), /data-flagged="2026-12-05"/);
  });

  it("a level typo is left off and listed", () => {
    const d = (day: string, level_m: number): DailyRow => ({ ...rows[2]!, day, level_m, storage_mcm: null });
    assert.match(text(page([d("2026-12-01", 656.8), d("2026-12-02", 200.438), d("2026-12-03", 656.6)])), /likely typing errors in the CWC record: 200\.44 m on 02 Dec 2026/);
  });

  it("opens the year in the URL and lists every monsoon, empty ones too", () => {
    const d = (day: string, inflow_measured_cumecs: number): DailyRow => ({ ...rows[2]!, day, inflow_measured_cumecs });
    const t = text(page([d("2024-07-23", 7576), d("2026-07-07", 2634), ...rows], res(fc), now, "2024"));
    assert.match(t, /Monsoon 2024, day by day/);
    assert.match(t, /7,576/);
    assert.match(t, /3 monsoons of inflow/);
    assert.match(t, /2025 — — — — \/ —/);
  });

  it("footer carries the disclaimer and the authority link", () => {
    const h = renderToStaticMarkup(<SiteFooter />);
    assert.match(h, /Not an official warning\. For flood warnings follow CWC and the Maharashtra Water Resources Department\./);
    assert.match(h, /href="https:\/\/ffs\.india-water\.gov\.in\/"/);
  });
});

describe("forecast on the dashboard", () => {
  it("has the disclaimer, the what-if note, run times and no skill", () => {
    const h = page(rows), t = text(h);
    assert.match(t, /4-day forecast/);
    assert.match(t, /Not an official warning/);
    assert.match(t, /what-if cases with all spillway gates closed/);
    assert.match(t, /run 05 Dec 2026, 05:30 IST/);
    assert.match(t, /fc-1\.0/);
    assert.equal(forecastMarks(h), 4);
    assert.doesNotMatch(h, /skill/i);
    assert.match(t, /No range yet: today/);
  });

  it("a stale run is named, not shown", () => {
    const h = page(rows, res(fc), new Date("2026-12-08T12:00:00Z"));
    assert.match(text(h), /This forecast is 3 days old\. It is not shown/);
    assert.equal(forecastMarks(h), 0);
    assert.doesNotMatch(text(h), /657\.11/);
  });

  it("no recent release: the headline figure falls back to the no-release level and says so", () => {
    const t = text(page(rows, res({ ...fc, run: { ...fc.run, flags: ["missing_release"] }, level: { ...fc.level, current_release: [] } })));
    assert.match(t, /Level on 9 Dec 657\.33 m forecast If nothing is released/);
    assert.match(t, /not available: no recent CWC release/);
  });

  it("withheld levels leave the inflow and the reason", () => {
    const t = text(page(rows, res({ ...fc, level: null, run: { ...fc.run, flags: ["start_lag"] } })));
    assert.equal(t.split("withheld: CWC data is behind").length - 1, 8);
    assert.match(t, /CWC data is behind; the level forecast is withheld\./);
    assert.match(t, /No current level forecast/);
    assert.match(t, /1\.4/);
  });

  it("marks days above full level from the API flag", () => {
    const h = page(rows, res({ ...fc, level: { no_spill: steps([658.8, 659.6, 660.2, 660.9], [1, 2, 3]), current_release: [] } }));
    assert.equal(h.split(">above full level<").length - 1, 3);
  });

  it("no run yet and a bad response are told apart", () => {
    assert.match(text(page(rows, res(null))), /No forecast has run yet/);
    assert.equal(res({ run: 5 }).ok, false);
    assert.equal(res(fc, {}).ok, false);
  });

  it("helpers: null inflow stays null, notices do not repeat, age counts IST days", () => {
    assert.equal(forecastRows({ ...fc, inflow: [{ cwc_day: days[0]!, lead_day: 0, det: null }] })[0]!.inflow, null);
    assert.equal(flagNotices(["start_lag", "stale_start", "x"]).length, 1);
    assert.deepEqual(staleInfo(meta, new Date("2026-12-06T19:00:00Z")), { ageDays: 2, stale: true });
    assert.deepEqual(staleInfo(meta, new Date("2026-12-06T10:00:00Z")), { ageDays: 1, stale: false });
    assert.equal(staleInfo({ ...meta, stale_rule: "?", stale: true }, now).stale, true);
  });
});

describe("rain, range, evaporation and map", () => {
  const range = (p10: number, p50: number, p90: number) => ({ p10, p50, p90 });
  const wet: ForecastData = {
    ...fc, run: { ...fc.run, model: "ecmwf_ifs" },
    inflow: days.map((cwc_day, lead_day) => ({ cwc_day, lead_day, det: 300 + lead_day, range: range(120, 290, 640) })),
    rain: days.map((cwc_day, lead_day) => ({ cwc_day, lead_day, det: 42.5, range: range(10, 35, 88.8) })),
    rain_by_subbasin: Array.from({ length: 19 }, (_, i) => ({ code: `U-${String(i + 1).padStart(2, "0")}`, steps: days.map((cwc_day) => ({ cwc_day, rain_mm: i === 3 ? null : 70 + i })) })),
    evaporation: days.map((cwc_day) => ({ cwc_day, evaporation_mm: 4.4, evaporation_mcm: 0.37 })),
  };

  it("shows the range beside rain and inflow with what it leaves out", () => {
    const t = text(page(rows, res(wet)));
    assert.match(t, /Sun 6 Dec 42\.5 10\.0 to 88\.8 300\.0 120\.0 to 640\.0/);
    assert.match(t, /51 ECMWF ensemble runs.*not errors in our river model, and has not been checked against a monsoon/);
    assert.match(t, /ECMWF HRES \(9 km grid\)/);
  });

  it("a day without a gauge reading is a gap, not zero", () => {
    const h = page(rows);
    assert.match(h, /data-gap="2026-12-03"/);
    assert.doesNotMatch(h, /data-gap="2026-12-04"/); // a measured zero is a reading
    assert.match(text(h), /12 mm at the dam since 02 Dec 2026, read on 2 of 4 days/);
  });

  it("evaporation is derived and quotes the last day that has a volume", () => {
    const t = text(page(rows));
    assert.match(t, /About 0\.43 million m³ left the lake surface on 04 Dec 2026, as much as a steady flow of 5\.0 m³\/s/);
    assert.match(t, /Derived from weather data/);
  });

  it("an API without the new endpoints leaves honest panels", () => {
    const t = text(page(rows, res(fc), now, undefined, { rain: down, evaporation: down }));
    assert.match(t, /dam gauge record is not available \(API unreachable\)/);
    assert.match(t, /Not available yet \(API unreachable\)/);
    assert.match(t, /current forecast run carries no rain figures/);
  });

  it("the map shows forecast rain for all 19 sub-basins, or a replay that says so", () => {
    const h = page(rows, res(wet)), t = text(h);
    assert.match(t, /06 Dec 2026 Forecast/);
    assert.match(t, /Navja 70\.0 70\.0 70\.0 70\.0/);
    assert.match(t, /Gojegaon —/); // missing stays missing, and takes the mean with it
    for (const u of map.units) assert.ok(t.includes(`${u.name} `), u.name);
    assert.doesNotMatch(t, /U-\d\d/); // codes are for the API; people read names
    const dry = text(page(rows, res({ ...wet, rain_by_subbasin: wet.rain_by_subbasin!.map((u) => ({ ...u, steps: u.steps.map((s) => ({ ...s, rain_mm: 0 })) })) })));
    assert.match(dry, /Lake level on 05 Dec 2026, measured/);
    assert.match(text(page(rows)), /Lake level on 05 Dec 2026, measured/);
  });

  it("an old forecast does not reach the map or the rain chart", () => {
    const t = text(page(rows, res(wet), new Date("2026-12-12T12:00:00Z")));
    assert.match(t, /657\.29 m Lake level on 05 Dec 2026, measured/);
    assert.doesNotMatch(t, /88\.8/);
  });
});
