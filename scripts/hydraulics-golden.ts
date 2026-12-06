/**
 * Write data/reference/hydraulics_golden.json: synthetic, deterministic cases with the TypeScript
 * output, so the Python port (models/koyna_model/hydraulics.py) can be held equal to it.
 *
 *   npm run golden:hydraulics -w @koyna/scripts
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  EacCurve, HYDRAULICS_METHOD_VERSION, loadHydraulicsParams, outletCapacity, powerhouseDraw,
  routeLevelPool, spillwayDischarge, type RoutingStepInput,
} from "@koyna/hydrology";

const root = path.resolve(import.meta.dirname, "..");
const params = loadHydraulicsParams(JSON.parse(readFileSync(path.join(root, "data/reference/koyna_hydraulics.json"), "utf8")));
const curve = EacCurve.fromCsv(readFileSync(path.join(root, "data/reference/koyna_reservoir_curve.csv"), "utf8"), "koyna reservoir curve");

const cases: unknown[] = [];

// 20 spillway: 5 levels x 4 opening patterns
const spillLevels = [648, 651, 655, 660, 664.4];
const patterns: number[][] = [
  [0, 0, 0, 0, 0, 0], [9, 9, 9, 9, 9, 9], [1, 2, 3, 4, 5, 6], [0, 0.5, 9, 4.5, 0, 2.25],
];
for (const level of spillLevels) for (const openings of patterns) {
  cases.push({ kind: "spillway", input: { levelM: level, openingsM: openings }, output: spillwayDischarge(level, openings, params) });
}

// 10 outlet
for (let i = 0; i < 10; i++) {
  const level = Math.round((608.5 + (i * (664.4 - 608.5)) / 9) * 1e4) / 1e4;
  cases.push({ kind: "outlet", input: { levelM: level }, output: outletCapacity(level, params) });
}

// 5 powerhouse
for (const [a, b] of [[0, 0], [100, 101.43], [3500, 3523], [12.5, 12.6], [0, 1430]] as const) {
  cases.push({ kind: "powerhouse", input: { muPrev: a, muNow: b }, output: powerhouseDraw(a, b, params) });
}

// 15 routing
const routing: { start: number; dt: number; n: number; inflow: number; open: number; fixed: number; evap: number }[] = [
  { start: 620, dt: 24, n: 5, inflow: 300, open: 0, fixed: 50, evap: 4 },
  { start: 630, dt: 24, n: 10, inflow: 800, open: 0, fixed: 100, evap: 3 },
  { start: 640, dt: 1, n: 24, inflow: 500, open: 0, fixed: 80, evap: 0.2 },
  { start: 645, dt: 24, n: 30, inflow: 500, open: 0, fixed: 150, evap: 5 },
  { start: 650, dt: 1, n: 48, inflow: 2000, open: 0, fixed: 100, evap: 0 },
  { start: 655, dt: 1, n: 12, inflow: 1000, open: 3, fixed: 100, evap: 0.1 },
  { start: 655, dt: 24, n: 10, inflow: 3000, open: 4, fixed: 100, evap: 2 },
  { start: 658, dt: 1, n: 48, inflow: 3000, open: 6, fixed: 100, evap: 0 },
  { start: 658, dt: 24, n: 7, inflow: 6000, open: 9, fixed: 100, evap: 3 },
  { start: 660, dt: 1, n: 24, inflow: 2500, open: 2, fixed: 0, evap: 0.3 },
  { start: 660, dt: 24, n: 3, inflow: 800, open: 6, fixed: 200, evap: 4 },
  { start: 652, dt: 1, n: 1, inflow: 900, open: 1, fixed: 50, evap: 0 },
  { start: 635, dt: 24, n: 20, inflow: 100, open: 0, fixed: 250, evap: 6 },
  { start: 656, dt: 1, n: 36, inflow: 2500, open: 7, fixed: 100, evap: 0.25 },
  { start: 647, dt: 24, n: 15, inflow: 1200, open: 0.5, fixed: 60, evap: 1 },
];
for (const r of routing) {
  const steps: RoutingStepInput[] = Array.from({ length: r.n }, (_, i) => ({
    inflowCumecs: r.inflow * (1 + 0.2 * Math.sin(i / 3)),
    gateOpeningsM: Array(6).fill(r.open) as number[],
    fixedReleaseCumecs: r.fixed,
    evaporationMm: r.evap,
  }));
  cases.push({ kind: "routing", input: { startLevelM: r.start, dtHours: r.dt, steps }, output: routeLevelPool(r.start, steps, r.dt, curve, params) });
}

writeFileSync(path.join(root, "data/reference/hydraulics_golden.json"), JSON.stringify({ methodVersion: HYDRAULICS_METHOD_VERSION, synthetic: true, cases }, null, 1) + "\n");
console.log(`wrote ${cases.length} cases`);
