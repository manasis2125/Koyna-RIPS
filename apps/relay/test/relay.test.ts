import assert from "node:assert/strict";
import { test } from "node:test";
import { relay, type RelayFetcher } from "../src/relay.js";

const SECRET = "s".repeat(40);
const now = new Date("2026-12-19T10:00:00Z");
const ok = { method: "GET", url: "/ffs?code=HHS&since=2026-12-09T00:00:00", authorization: `Bearer ${SECRET}` };
const row = { time: "2026-12-19T08:00:00", code: "HHS", value: 652.1, qcFlag: "raw" as const };
const never: RelayFetcher = async () => assert.fail("CWC was called");

test("returns the readings CWC gave", async () => {
  const calls: unknown[] = [];
  const fetcher: RelayFetcher = async (code, o) => { calls.push([code, o.since]); return { records: [row], skipped: 1 }; };
  assert.deepEqual(await relay(ok, SECRET, { fetcher, now }), { status: 200, body: { records: [row], skipped: 1 } });
  assert.deepEqual(calls, [["HHS", "2026-12-09T00:00:00"]]);
});

test("without a strong secret the relay is closed", async () => {
  for (const s of [undefined, "", "short"]) {
    assert.equal((await relay({ ...ok, authorization: `Bearer ${s}` }, s, { fetcher: never, now })).status, 503);
  }
});

test("a missing or wrong token is refused before CWC is called", async () => {
  for (const authorization of [undefined, "", SECRET, "Bearer wrong", `Bearer ${SECRET}x`]) {
    assert.equal((await relay({ ...ok, authorization }, SECRET, { fetcher: never, now })).status, 401);
  }
});

test("only GET, known codes and a short window", async () => {
  const status = async (o: object) => (await relay({ ...ok, ...o }, SECRET, { fetcher: never, now })).status;
  assert.equal(await status({ method: "POST" }), 405);
  for (const url of [
    "/ffs", "/ffs?code=XXX&since=2026-12-09T00:00:00", "/ffs?code=HHS", "/ffs?code=HHS&since=2026-12-09",
    "/ffs?code=HHS&since=2026-13-45T00:00:00", "/ffs?code=HHS&since=2020-01-01T00:00:00",
  ]) assert.equal(await status({ url }), 400, url);
});

test("a CWC failure is a 502 that shows its HTTP status but no addresses", async () => {
  const fail = async (e: Error) => relay(ok, SECRET, { fetcher: async () => { throw e; }, now });
  assert.deepEqual(await fail(new Error("FFS HHS: HTTP 522")), { status: 502, body: { error: "cwc: HTTP 522" } });
  assert.deepEqual(await fail(new TypeError("connect ECONNREFUSED 203.0.113.7")), { status: 502, body: { error: "cwc: TypeError" } });
});
