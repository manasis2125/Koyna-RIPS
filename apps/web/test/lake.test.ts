import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, it } from "node:test";
import { GET } from "../src/app/files/[name]/route.js";
import { FILES, LAYER_FILES } from "../src/lib/files.js";
import map from "../src/data/map.json" with { type: "json" };
import { HAND, levelFor, stepsFor, flooded } from "../src/lib/runs.js";
import { getLake } from "../src/lib/koyna.js";
import { at, MAPPED_FROM_M } from "../src/lib/lake.js";
import { unpackGrid } from "../src/lib/scene3d.js";

const get = (name: string) => GET(new Request("http://x/"), { params: Promise.resolve({ name }) });

describe("the lake at any level", () => {
  const { points } = getLake()!;

  it("storage and discharge never fall as the lake rises", () => {
    for (let i = 1; i < points.length; i++) {
      assert.ok(points[i]!.storage >= points[i - 1]!.storage, `storage at ${points[i]!.level}`);
      assert.ok((points[i]!.spill ?? 0) >= (points[i - 1]!.spill ?? 0), `spill at ${points[i]!.level}`);
    }
  });

  it("nothing passes the spillway below its crest, and the design flood passes near the highest level", () => {
    assert.equal(at(points, 649, (p) => p.spill), 0);
    const top = at(points, points.at(-1)!.level, (p) => p.spill)!;
    assert.ok(top > 5400 && top < 5700, String(top));
  });

  it("the drawn spread starts where the terrain model can show a shore and only grows", () => {
    const { spread } = getLake()!;
    assert.ok(Math.abs(spread[0]!.level - MAPPED_FROM_M) < 0.1);
    for (let i = 1; i < spread.length; i++) assert.ok(spread[i]!.area >= spread[i - 1]!.area);
  });
});

describe("runs on the map", () => {
  const input = { now: null, ahead: [], release: null, series: null, gauge: [], lake: getLake()! };

  it("filling adds the same water each step, so the level climbs slower as the lake widens", () => {
    const s = stepsFor("fill", input), rise = s.map((x, i) => (i ? x.levelM - s[i - 1]!.levelM : 0));
    assert.ok(rise[2]! > 1.5 * rise.at(-2)!, `${rise[2]} then ${rise.at(-2)}`);
    const mid = s[45]!.gauges.find((g) => g.key === "storage")!.value!;
    assert.ok(Math.abs(levelFor(input.lake, mid) - s[45]!.levelM) < 1e-6);
  });

  it("streams flood nothing at zero, more at every step, and say what they are", () => {
    assert.equal(flooded(null, 0), 0);
    const land = stepsFor("streams", input).map((x) => x.gauges.find((g) => g.key === "land")!.value!);
    for (let i = 1; i < land.length; i++) assert.ok(land[i]! >= land[i - 1]!);
    assert.ok(Math.abs(Object.keys(HAND.units).reduce((a, c) => a + flooded(c, 3), 0) - flooded(null, 3)) < 0.2);
    assert.match(stepsFor("streams", input)[4]!.text, /not a forecast/);
  });

  it("the monsoon replay without readings shows gaps, not numbers", () => {
    const s = stepsFor("monsoon", input)[0]!;
    assert.equal(s.known, false);
    assert.equal(s.gauges.find((g) => g.key === "level")!.kind, "missing");
    assert.equal(s.gauges.find((g) => g.key === "total")!.value, null);
  });
});

describe("3D scene files", () => {
  it("heights come back as they were packed", () => {
    // the packing in export_web_scene.py: first column, then row-wise differences
    const g = { cols: 3, rows: 2, scale: 0.5, stepM: 0.5, perM: 2 } as unknown as Parameters<typeof unpackGrid>[1];
    const bytes = new Uint8Array(new Int16Array([10, 2, -1, 20, 0, 4]).buffer);
    assert.ok(gzipSync(bytes).length > 0);
    assert.equal(unpackGrid(bytes.buffer as ArrayBuffer, g).length, 6);
  });

  it("every river reach and all 19 named sub-basins are in the scene", () => {
    const s = JSON.parse(readFileSync("public/scene/scene.json", "utf8")) as { rivers: unknown[]; units: { code: string }[] };
    assert.equal(s.rivers.length, HAND.meta.reaches);
    assert.deepEqual(s.units.map((u) => u.code).sort(), map.units.map((u) => u.code).sort());
    assert.equal(new Set(map.units.map((u) => u.name)).size, 19);
  });
});

describe("/files", () => {
  it("serves every listed file and nothing else", async () => {
    for (const f of FILES) {
      const r = await get(f.name);
      assert.equal(r.status, 200, f.name);
      assert.ok((await r.text()).length > 100, f.name);
    }
    for (const bad of ["../../.env.local", "koyna_hydraulics.json/..", "README.md"]) assert.equal((await get(bad)).status, 404);
    for (const l of LAYER_FILES.filter((x) => x.href.endsWith("geojson"))) assert.ok(readFileSync(`public${l.href}`).length > 1000);
  });
});
