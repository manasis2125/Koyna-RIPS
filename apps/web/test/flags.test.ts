import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { explainFlag, FLAG_TEXT } from "../src/lib/flags.js";

describe("derived-inflow flags", () => {
  // Every flag computeInflow (packages/ingest) and backCalculateInflow / qcDaily (packages/hydrology) can emit.
  const EMITTED = [
    "outflow_missing", "level_missing", "no_prior_day", "provisional",
    "negative_inflow", "time_gap", "level_out_of_range", "non_increasing_time",
    "level_implausible", "level_beyond_eac", "level_spike", "storage_mismatch", "inflow_zero_not_computed",
  ];
  it("every emitted flag has plain-language text", () => {
    for (const f of EMITTED) assert.ok(explainFlag(f).known, f);
    assert.deepEqual(Object.keys(FLAG_TEXT).sort(), [...EMITTED].sort());
  });
  it("time_gap and spike flags warn that the value may be unreliable", () => {
    for (const f of ["time_gap", "level_spike", "level_implausible"]) {
      assert.match(explainFlag(f).text, /may be unreliable/, f);
      assert.equal(explainFlag(f).tone, "caution");
    }
  });
  it("an unknown flag falls back to the raw token", () => {
    assert.deepEqual(explainFlag("mystery_flag"), { flag: "mystery_flag", known: false, text: "mystery_flag", tone: "caution" });
    assert.equal(explainFlag("toString").known, false);
  });
});
