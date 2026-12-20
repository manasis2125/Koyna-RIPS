import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ENDPOINTS, liveTarget } from "../src/lib/openapi.js";
import { calendar, catchmentMean, layerClass, monsoonFrames, rainClass } from "../src/lib/rain.js";
import map from "../src/data/map.json";
import monsoon from "../src/data/monsoon-rain.json";

describe("API page", () => {
  it("documents every endpoint and every field in words", () => {
    assert.deepEqual(ENDPOINTS.map((e) => e.path), ["/reservoir/latest", "/reservoir/daily", "/rain/daily", "/evaporation/daily", "/forecast/latest", "/status"]);
    for (const e of ENDPOINTS) {
      assert.ok(e.fields.length > 0, e.path);
      assert.doesNotMatch(e.fields.map((f) => f.type).join(), /undefined/);
      assert.deepEqual(e.fields.filter((f) => !f.text).map((f) => f.name), []);
    }
    const f = ENDPOINTS.find((e) => e.path === "/forecast/latest")!.fields;
    assert.deepEqual(f.filter((x) => x.name === "p90").map((x) => x.depth), [2, 2]);
    assert.equal(ENDPOINTS[0]!.fields.find((x) => x.name === "level_m")!.type, "number or null");
  });

  it("Run reaches documented endpoints and dates only", () => {
    const q = (s: string) => new URLSearchParams(s);
    assert.equal(liveTarget(["rain", "daily"], q("from=2026-07-01&to=2026-07-03&x=1")), "/api/v1/rain/daily?from=2026-07-01&to=2026-07-03");
    assert.equal(liveTarget(["rain", "daily"], q("from=../../secret")), "/api/v1/rain/daily");
    assert.equal(liveTarget(["status"], q("from=2026-07-01")), "/api/v1/status");
    for (const p of [["admin"], ["..", "health"], ["reservoir", "latest", ".."], ["reservoir%2Flatest"], []]) assert.equal(liveTarget(p, q("")), null);
  });
});

describe("map data", () => {
  it("has the 19 sub-basins, and rain for every one on every monsoon day", () => {
    assert.equal(map.units.length, 19);
    assert.ok(Math.abs(map.units.reduce((s, u) => s + u.areaKm2, 0) - 902.05) < 0.5);
    assert.deepEqual(monsoon.codes, map.units.map((u) => u.code));
    const frames = monsoonFrames(monsoon);
    assert.equal(frames.length, 153);
    assert.equal(frames.at(-1)!.day, `${monsoon.start.slice(0, 4)}-10-31`);
    assert.ok(frames.every((f) => catchmentMean(f, map.units) !== null));
  });

  it("the mean is weighted by area and refuses a partial catchment", () => {
    const units = [{ code: "a", areaKm2: 1 }, { code: "b", areaKm2: 3 }];
    assert.equal(catchmentMean({ day: "x", mm: { a: 0, b: 4 } }, units), 3);
    assert.equal(catchmentMean({ day: "x", mm: { a: 0, b: null } }, units), null);
  });

  it("classes follow IMD and calendars keep gaps", () => {
    assert.deepEqual([0, 0.05, 0.1, 2.4, 15.6, 64.5, 115.6, 300].map(rainClass), [0, 0, 1, 1, 3, 4, 5, 6]);
    assert.deepEqual([layerClass(10, 10, 20), layerClass(20, 10, 20), layerClass(5, 5, 5)], [1, 6, 1]);
    assert.deepEqual(calendar([{ day: "2026-07-01", value: 0 }, { day: "2026-07-03", value: null }], "2026-07-04").map((d) => d.value), [0, null, null, null]);
    assert.deepEqual(calendar([], "2026-07-04"), []);
  });
});
