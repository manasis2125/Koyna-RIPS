import assert from "node:assert/strict";
import { test } from "node:test";
import { ageSeconds, classifyFreshness, CRITICAL_AFTER_S, STALE_AFTER_S } from "../src/freshness.js";

const H = 3600;

test("classifies fresh, stale and critical at the documented thresholds", () => {
  assert.equal(classifyFreshness(0), "fresh");
  assert.equal(classifyFreshness(STALE_AFTER_S - 1), "fresh");
  assert.equal(classifyFreshness(STALE_AFTER_S), "stale");
  assert.equal(classifyFreshness(CRITICAL_AFTER_S - 1), "stale");
  assert.equal(classifyFreshness(CRITICAL_AFTER_S), "critical");
  assert.equal(classifyFreshness(30 * 24 * H), "critical");
});

test("unknown when there is no age, and fresh for negative age (clock skew)", () => {
  assert.equal(classifyFreshness(null), "unknown");
  assert.equal(classifyFreshness(Number.NaN), "unknown");
  assert.equal(classifyFreshness(-5), "fresh");
});

test("accepts per-dataset thresholds and rejects an inverted pair", () => {
  assert.equal(classifyFreshness(2 * H, { staleAfterS: 1 * H, criticalAfterS: 3 * H }), "stale");
  assert.throws(() => classifyFreshness(1, { staleAfterS: 10, criticalAfterS: 10 }), /greater/);
});

test("ageSeconds parses ISO timestamps and rejects bad input", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(ageSeconds("2026-12-06T11:00:00Z", now), 3600);
  assert.equal(ageSeconds(null, now), null);
  assert.equal(ageSeconds("not-a-date", now), null);
});
