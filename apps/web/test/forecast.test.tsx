import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ForecastView } from "../src/components/forecast/ForecastView.js";
import type { ApiResult } from "../src/lib/api.js";
import { checkForecast, flagNotices, forecastRows, staleInfo, type ForecastData } from "../src/lib/forecast.js";
import { down, meta as resMeta, okLatest, rows } from "./fixtures.js";

const meta = {
  disclaimer: "Public forecast, not an official warning",
  authority: { name: "CWC Flood Forecasting System", url: "https://ffs.india-water.gov.in/" },
  issue_day: "2026-12-13", stale: false, stale_rule: "age_days = today (IST) - issue_day; stale when > 1",
  frl_m: 659.43, frl_source: "x",
};
const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"];
const steps = (levels: number[], above: number[] = []) =>
  levels.map((level_m, i) => ({ cwc_day: days[i]!, lead_day: i, level_m, flags: above.includes(i) ? ["above_frl"] : [] }));
const base: ForecastData = {
  run: { model: "ecmwf_ifs025", model_run_utc: "2026-12-13T00:00:00.000Z", issued_at: "2026-12-13T09:00:00.000Z", pipeline_version: "fc-1.0", flags: ["missing_release"], current_release_cumecs: null },
  inflow: days.map((cwc_day, lead_day) => ({ cwc_day, lead_day, det: [1.1, 1.1, 1.0, 1.0][lead_day]! })),
  level: { no_spill: steps([652.9, 652.9, 652.9, 652.9]), current_release: [] },
  level_unavailable_reason: null,
};
const res = (data: unknown, m: unknown = meta) => checkForecast({ ok: true, data, meta: m } as ApiResult<unknown>);
const at = (iso: string) => new Date(iso);
const html = (data: unknown, now = at("2026-12-13T10:00:00Z"), reservoir: typeof okLatest | typeof down = okLatest) =>
  renderToStaticMarkup(<ForecastView forecast={res(data)} reservoir={reservoir} now={now} />);

describe("forecast page", () => {
  it("missing release: no-release levels only, with disclaimer and authority link", () => {
    const h = html(base);
    assert.match(h, /not an official warning/i);
    assert.ok(h.includes(meta.authority.url));
    assert.match(h, /652\.90/);
    assert.match(h, /not available: no recent CWC release/);
    assert.match(h, /13 Dec 2026, 05:30 IST/);
    assert.match(h, /fc-1\.0/);
    assert.doesNotMatch(h, /p10|p90|<svg[^>]*role="img"/);
  });
  it("level null: both level columns say withheld, inflow stays", () => {
    for (const flag of ["start_lag", "stale_start"]) {
      const h = html({ ...base, level: null, run: { ...base.run, flags: [flag] } });
      assert.equal(h.split("withheld: CWC data is behind").length - 1, 8);
      assert.match(h, /CWC data is behind; the level forecast is withheld\./);
      assert.match(h, /1\.1/);
    }
    assert.equal(flagNotices(["start_lag", "stale_start", "x"]).length, 1);
  });
  it("a null inflow is a dash, never zero", () => {
    const r = forecastRows({ ...base, inflow: [{ cwc_day: days[0]!, lead_day: 0, det: null }] });
    assert.equal(r[0]!.inflow, null);
    assert.equal(r.length, 4); // level days without an inflow still get a row
  });
  it("above-FRL days come from the API flag", () => {
    const h = html({ ...base, level: { no_spill: steps([658.8, 659.6, 660.2, 660.9], [1, 2, 3]), current_release: [] } });
    assert.equal(h.split(">above FRL<").length - 1, 3);
  });
  it("age is counted in IST days at render time", () => {
    assert.deepEqual(staleInfo(meta, at("2026-12-14T19:00:00Z")), { ageDays: 2, stale: true });
    assert.deepEqual(staleInfo(meta, at("2026-12-14T10:00:00Z")), { ageDays: 1, stale: false });
    assert.equal(staleInfo({ ...meta, stale_rule: "?", stale: true }, at("2026-12-13T10:00:00Z")).stale, true);
    assert.match(html(base, at("2026-12-16T10:00:00Z")), /This forecast is 3 days old\./);
  });
  it("negative derived inflow now is shown signed with its flag", () => {
    const row = { ...rows[2]!, inflow_derived_cumecs: -69.36, inflow_derived_flags: ["time_gap"] };
    const h = renderToStaticMarkup(<ForecastView forecast={res(base)} reservoir={{ ok: true, data: row, meta: resMeta }} now={at("2026-12-13T10:00:00Z")} />);
    assert.match(h, /−69\.4/);
    assert.match(h, /time_gap/);
  });
  it("no run, failed call and bad shape are told apart from data", () => {
    assert.match(html(null), /No forecast has run yet/);
    assert.match(html(null), /not an official warning/i);
    const failed = renderToStaticMarkup(<ForecastView forecast={down} reservoir={down} now={at("2026-12-13T10:00:00Z")} />);
    assert.match(failed, /Forecast service unavailable/);
    assert.match(failed, /Data unavailable/);
    assert.equal(res({ run: 5 }).ok, false);
    assert.equal(res(base, {}).ok, false);
  });
});
