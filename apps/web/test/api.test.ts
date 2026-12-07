import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { getDaily, getLatest, getStatus } from "../src/lib/api.js";
import { meta, rows } from "./fixtures.js";

const BASE = "http://api.example.test";
afterEach(() => { mock.restoreAll(); delete process.env.API_BASE_URL; });

function stubFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  return mock.method(globalThis, "fetch", impl);
}

describe("api", () => {
  it("missing API_BASE_URL is not configured", async () => {
    delete process.env.API_BASE_URL;
    assert.deepEqual(await getLatest(), { ok: false, error: "API not configured" });
  });

  it("getDaily passes the range, revalidate and a timeout signal", async () => {
    process.env.API_BASE_URL = BASE + "/";
    const f = stubFetch(async () => Response.json({ data: rows, meta }));
    const r = await getDaily("2026-12-01", "2026-12-05");
    assert.deepEqual(r, { ok: true, data: rows, meta });
    const [url, init] = f.mock.calls[0]!.arguments as [string, RequestInit & { next?: { revalidate: number } }];
    assert.equal(url, `${BASE}/api/v1/reservoir/daily?from=2026-12-01&to=2026-12-05`);
    assert.equal(init.next?.revalidate, 300);
    assert.ok(init.signal instanceof AbortSignal);
  });

  it("HTTP, network, JSON and shape errors become short messages without the URL", async () => {
    process.env.API_BASE_URL = BASE;
    const cases: Array<() => Promise<Response>> = [
      async () => new Response("nope", { status: 503 }),
      async () => { throw new TypeError(`fetch failed ${BASE}`); },
      async () => { throw new DOMException("timed out", "TimeoutError"); },
      async () => new Response("{not json", { status: 200 }),
      async () => Response.json({ rows: [] }),
    ];
    for (const c of cases) {
      mock.restoreAll();
      stubFetch(c);
      const r = await getStatus();
      assert.equal(r.ok, false);
      if (!r.ok) {
        assert.ok(r.error.length > 0 && r.error.length < 60, r.error);
        assert.doesNotMatch(r.error, /example|http:/);
      }
    }
  });
});
