import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { csvFilename, toCsv } from "../src/lib/csv.js";
import { rows } from "./fixtures.js";

describe("csv", () => {
  it("header is API keys in order; null empty; arrays joined; fields escaped", () => {
    const lines = toCsv(rows).trimEnd().split("\r\n");
    assert.equal(lines[0], Object.keys(rows[0]!).join(","));
    assert.equal(lines[2], '2026-12-04,,,47.9,,,FOL:raw,wb-1.0,level_missing,2026-12-05T03:20:00.000Z');
    assert.match(lines[3]!, /^2026-12-05,657.29,2788.6,52.4,18.25,-7.3,"FIN:raw,FOL:raw,HHS:raw,STR:raw",wb-1.0,negative_inflow,/);
    assert.equal(toCsv([{ a: 'say "hi"', b: ["x", "y"] }] as never), 'a,b\r\n"say ""hi""",x;y\r\n');
  });
  it("empty result still has the API header", () => {
    assert.equal(toCsv([]).split("\r\n")[0], Object.keys(rows[0]!).join(","));
  });
  it("filename", () => {
    assert.equal(csvFilename({ from: "2026-08-09", to: "2026-12-06" }), "koyna-reservoir-daily_2026-08-09_2026-12-06.csv");
  });
});
