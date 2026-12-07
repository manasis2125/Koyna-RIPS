import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { freshness } from "../src/lib/freshness.js";

const H = 3_600_000;
const now = new Date("2026-12-06T12:00:00.000Z");
const ago = (h: number) => new Date(now.getTime() - h * H).toISOString();

describe("freshness thresholds", () => {
  it("25 h green, 26 h amber, 49 h amber, 50 h red, null red", () => {
    assert.equal(freshness(ago(25), now), "green");
    assert.equal(freshness(ago(26), now), "amber");
    assert.equal(freshness(ago(49), now), "amber");
    assert.equal(freshness(ago(50), now), "red");
    assert.equal(freshness(null, now), "red");
  });
  it("a reading more than 1 h in the future is red; within 1 h of skew stays green", () => {
    assert.equal(freshness(ago(-0.5), now), "green");
    assert.equal(freshness(ago(-1.5), now), "red");
    assert.equal(freshness(ago(-24 * 365 * 36), now), "red"); // 2062 instead of 2026
  });
  it("unparseable time is red", () => {
    assert.equal(freshness("not a time", now), "red");
  });
});
