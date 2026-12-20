import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DailyRow } from "../src/lib/api.js";
import { niceTicks, linePath, inflowBin } from "../src/lib/chart.js";
import { buildDashboard, headline, monsoon, parseYear, unpack, yearStats } from "../src/lib/dashboard.js";
import { addDays } from "../src/lib/format.js";
import { getCurve, getOfficialEac, getReference } from "../src/lib/koyna.js";
import { rows } from "./fixtures.js";

const ref = getReference()!, curve = getCurve()!, eac = getOfficialEac()!;
const build = (data: DailyRow[], today: string) => buildDashboard(data, ref, curve, eac, today);
const row = (day: string, p: Partial<DailyRow>): DailyRow => ({
  ...rows[2]!, day, level_m: null, storage_mcm: null, outflow_cumecs: null, inflow_measured_cumecs: null,
  inflow_derived_cumecs: null, inflow_derived_flags: [], ...p,
});

describe("dashboard data", () => {
  it("packs one entry per calendar day up to today, missing days as null", () => {
    const d = build(rows, "2026-12-07");
    const u = unpack(d.series);
    assert.deepEqual(u.map((x) => x.day), ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
    assert.equal(u[1]!.level, null);
    assert.equal(u[3]!.level, null);
    assert.equal(u[2]!.derived, -7.3);
    assert.deepEqual(u[2]!.flags, ["negative_inflow"]);
  });

  it("FIN = 0 is missing, not zero", () => {
    const d = build([row("2026-12-05", { level_m: 657.29, inflow_measured_cumecs: 0 })], "2026-12-05");
    assert.equal(unpack(d.series)[0]!.inflow, null);
  });

  it("a season has 153 days, with nulls outside the record", () => {
    const u = unpack(build(rows, "2026-12-05").series);
    assert.equal(monsoon(u, 2026).length, 153);
    assert.ok(monsoon(u, 2026).every((x) => x.level === null));
  });

  it("season figures count the days read and only claim stored water when both ends were read", () => {
    const days = Array.from({ length: 153 }, (_, i) => row(addDays("2025-06-01", i), {
      level_m: 620 + i * 0.2, inflow_measured_cumecs: i === 50 ? 3000 : 10, outflow_cumecs: i === 60 ? 900 : 5,
    }));
    const s = yearStats(days2(days), 2025, curve);
    assert.equal(s.peakInflow!.day, "2025-07-21");
    assert.equal(s.peakRelease!.value, 900);
    assert.equal(s.inflowDays, 153);
    assert.ok(s.storedMcm! > 0);
    const late = yearStats(days2(days.slice(80)), 2025, curve);
    assert.equal(late.storedMcm, null);
    assert.equal(late.inflowDays, 73);
  });

  it("years run from the first to the newest monsoon with a level or inflow, newest first", () => {
    const d = build([row("2024-07-01", { level_m: 640 }), row("2026-07-01", { level_m: 641 })], "2026-07-01");
    assert.deepEqual(d.years.map((y) => y.year), [2026, 2025, 2024]);
    assert.equal(d.years[1]!.peakLevel, null);
  });

  it("before June the newest year is the last monsoon", () => {
    const d = build([row("2025-07-01", { level_m: 640 }), row("2026-03-01", { level_m: 641 })], "2026-03-01");
    assert.equal(d.years[0]!.year, 2025);
  });

  it("only years on record can be opened from the URL", () => {
    assert.equal(parseYear("2021", [2026, 2021]), 2021);
    assert.equal(parseYear("1999", [2026, 2021]), 2026);
    assert.equal(parseYear(undefined, [2026]), 2026);
  });

  const latest = build(rows, "2026-12-05").latest!;
  it("headline uses the present only for a current level", () => {
    assert.equal(headline({ ...latest, pctLive: 73.75, levelChangeM: -0.1 }, true), "Koyna is 74% full and falling");
    assert.equal(headline({ ...latest, pctLive: 73.75, levelChangeM: 1.2 }, true), "Koyna is 74% full and rising");
    assert.equal(headline({ ...latest, pctLive: 73.75, levelChangeM: 0.01 }, true), "Koyna is 74% full and steady");
    assert.equal(headline({ ...latest, pctLive: 73.75, levelChangeM: null }, true), "Koyna is 74% full");
    assert.equal(headline({ ...latest, pctLive: 75.1 }, false), "Koyna was 75% full on 05 Dec 2026");
    assert.equal(headline({ ...latest, pctLive: null }, true), "Koyna stands at 657.29 m");
  });
});

function days2(data: DailyRow[]) {
  return unpack(build(data, data.at(-1)!.day).series);
}

describe("chart helpers", () => {
  it("ticks cover the data, including negatives", () => {
    const t = niceTicks(-52, 102);
    assert.ok(t[0]! <= -52 && t.at(-1)! >= 102 && t.includes(0));
    assert.ok(niceTicks(5, 5).length >= 2);
  });
  it("a gap lifts the pen", () => {
    assert.equal(linePath([[0, 1], [1, null], [2, 3], [3, 4]]), "M0,1M2,3L3,4");
  });
  it("bins rise with inflow and zero falls in the first", () => {
    assert.equal(inflowBin(0), 0);
    assert.equal(inflowBin(100), 1);
    assert.equal(inflowBin(99999), 6);
  });
});
