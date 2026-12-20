import assert from "node:assert/strict";
import { test } from "node:test";
import { relayFetcher } from "../src/ffs/relay.js";

const SECRET = "s".repeat(40);
const row = { time: "2026-12-19T08:00:00", code: "HHS", value: 652.1, qcFlag: "raw" };
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test("asks the relay for one code and window, with the secret in the header only", async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  const impl = (async (url: string, init?: RequestInit) => {
    seen = { url, init };
    return new Response(JSON.stringify({ records: [row], skipped: 2 }));
  }) as typeof fetch;
  const r = await relayFetcher("https://relay.test", SECRET, impl)("HHS", { since: "2026-12-09T00:00:00" });
  assert.deepEqual(r, { records: [row], skipped: 2 });
  assert.equal(seen!.url, "https://relay.test/ffs?code=HHS&since=2026-12-09T00%3A00%3A00");
  assert.ok(!seen!.url.includes(SECRET));
  assert.equal(new Headers(seen!.init!.headers).get("authorization"), `Bearer ${SECRET}`);
});

test("keeps a null reading as null", async () => {
  const r = await relayFetcher("https://relay.test", SECRET, reply(200, { records: [{ ...row, value: null }], skipped: 0 }))("HHS");
  assert.equal(r.records[0]!.value, null);
});

test("missing settings throw and never call out", async () => {
  const never = (async () => assert.fail("called")) as unknown as typeof fetch;
  await assert.rejects(relayFetcher(undefined, SECRET, never)("HHS"), /relay not configured/);
  await assert.rejects(relayFetcher("https://relay.test", undefined, never)("HHS"), /relay not configured/);
});

test("a relay error carries its status and cause", async () => {
  await assert.rejects(relayFetcher("https://relay.test", SECRET, reply(502, { error: "cwc: HTTP 522" }))("HHS"), /relay HTTP 502 \(cwc: HTTP 522\)/);
});

test("rejects replies that are not readings, instead of treating them as no data", async () => {
  for (const body of [{}, null, [], { records: [{ ...row, value: "652" }], skipped: 0 }, { records: [row] }]) {
    await assert.rejects(relayFetcher("https://relay.test", SECRET, reply(200, body))("HHS"), /unexpected reply/);
  }
  const html = (async () => new Response("<html>")) as typeof fetch;
  await assert.rejects(relayFetcher("https://relay.test", SECRET, html)("HHS"), /unexpected reply/);
});
