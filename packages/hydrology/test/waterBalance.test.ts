import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EacCurve, buildReservoirCurves } from "../src/eac.js";
import { backCalculateInflow } from "../src/waterBalance.js";

// Synthetic prismatic reservoir: constant 100 km² area ⇒ 100 MCM per metre. Easy to check by hand.
const prism = buildReservoirCurves(new EacCurve(
  Array.from({ length: 11 }, (_, i) => ({ elevation: 600 + i, capacity: 1000 + 100 * i, area: 100 })),
  "prism",
));
const close = (a: number | null, b: number, tol = 1e-6) => assert.ok(a !== null && Math.abs(a - b) <= tol, `${a} vs ${b}`);

describe("backCalculateInflow", () => {
  it("computes I = ΔS/Δt + Q_out + E", () => {
    const [first, second] = backCalculateInflow([
      { time: "2025-07-15T08:00:00+05:30", levelM: 605.0, outflowCumecs: 0 },
      { time: "2025-07-16T08:00:00+05:30", levelM: 605.1, outflowCumecs: 50, evaporationMm: 5 },
    ], prism);

    assert.equal(first!.inflowCumecs, null); // no previous reading
    // ΔS = 0.1 m × 100 km² = 10 MCM over 86 400 s = 115.7407 m³/s
    close(second!.storageTermCumecs, 10e6 / 86400);
    // E = 5 mm × 100 km² = 500 000 m³ / 86 400 s = 5.787 m³/s
    close(second!.evaporationCumecs, 5e5 / 86400);
    close(second!.inflowCumecs, 10e6 / 86400 + 50 + 5e5 / 86400);
    assert.deepEqual(second!.flags, []);
  });

  it("keeps and flags negative inflow instead of clipping it", () => {
    const [, r] = backCalculateInflow([
      { time: "2025-03-01T08:00:00Z", levelM: 605.0, outflowCumecs: 0 },
      { time: "2025-03-02T08:00:00Z", levelM: 604.9, outflowCumecs: 20 },
    ], prism);
    close(r!.inflowCumecs, -10e6 / 86400 + 20);
    assert.ok(r!.flags.includes("negative_inflow"));
  });

  it("uses the actual interval and flags gaps", () => {
    const [, r] = backCalculateInflow([
      { time: "2025-07-01T08:00:00Z", levelM: 605.0, outflowCumecs: 0 },
      { time: "2025-07-03T08:00:00Z", levelM: 605.2, outflowCumecs: 0 },
    ], prism);
    close(r!.intervalHours, 48);
    close(r!.inflowCumecs, 20e6 / (2 * 86400));
    assert.ok(r!.flags.includes("time_gap"));
  });

  it("flags out-of-range levels without throwing", () => {
    const [, r] = backCalculateInflow([
      { time: "2025-07-01T08:00:00Z", levelM: 605.0, outflowCumecs: 0 },
      { time: "2025-07-02T08:00:00Z", levelM: 615.0, outflowCumecs: 0 },
    ], prism);
    assert.equal(r!.inflowCumecs, null);
    assert.ok(r!.flags.includes("level_out_of_range"));
  });

  it("flags non-increasing timestamps", () => {
    const [, r] = backCalculateInflow([
      { time: "2025-07-02T08:00:00Z", levelM: 605.0, outflowCumecs: 0 },
      { time: "2025-07-01T08:00:00Z", levelM: 605.1, outflowCumecs: 0 },
    ], prism);
    assert.equal(r!.inflowCumecs, null);
    assert.ok(r!.flags.includes("non_increasing_time"));
  });
});
