import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DataTable } from "../src/components/admin/parts.js";
import { bytes, duration } from "../src/lib/admin/copy.js";
import { pageNumber, wholeNumber } from "../src/lib/admin/query.js";
import { adminRequest } from "../src/lib/admin/request.js";
import { authConfig, isAllowedAuthCall } from "../src/lib/auth/config.js";

const TOKEN = { state: "ok", token: "t0ken" } as const;
const answer = (status: number, body: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { calls, options: { baseUrl: "http://api.test/", fetcher } };
};

describe("admin request", () => {
  it("never calls the API without a session", async () => {
    const a = answer(200, { data: 1, meta: {} });
    assert.deepEqual(await adminRequest("/me", { state: "signed_out" }, a.options), { state: "signed_out" });
    assert.equal(a.calls.length, 0);
  });

  it("maps the API's refusals: 401 is signed out, 403 is no access", async () => {
    assert.deepEqual(await adminRequest("/me", TOKEN, answer(401, {}).options), { state: "signed_out" });
    assert.deepEqual(await adminRequest("/me", TOKEN, answer(403, { data: "leak" }).options), { state: "forbidden" });
  });

  it("sends the token in a header, not in the address, and is never cached", async () => {
    const a = answer(200, { data: { email: "a@example.org" }, meta: { generated_at: "x" } });
    const r = await adminRequest<{ email: string }>("/me", TOKEN, a.options);
    assert.equal(r.state, "ok");
    assert.equal(a.calls[0]!.url, "http://api.test/api/v1/admin/me");
    assert.equal((a.calls[0]!.init.headers as Record<string, string>).Authorization, "Bearer t0ken");
    assert.equal(a.calls[0]!.init.cache, "no-store");
  });

  it("a failure is an error with no data", async () => {
    const r = await adminRequest("/me", TOKEN, answer(500, { error: "internal error" }).options);
    assert.deepEqual(r, { state: "error", status: 500, error: "internal error" });
    const down = await adminRequest("/me", TOKEN, { baseUrl: "http://api.test", fetcher: (async () => { throw new Error("x"); }) as typeof fetch });
    assert.deepEqual(down, { state: "error", status: null, error: "API unreachable" });
  });
});

describe("auth settings", () => {
  it("are missing unless both values are present and the secret is long enough", () => {
    const base = { SITE_PART: "admin", NEON_AUTH_BASE_URL: "https://auth.test/db/auth" };
    assert.equal(authConfig({}), null);
    assert.equal(authConfig(base), null);
    assert.equal(authConfig({ ...base, NEON_AUTH_COOKIE_SECRET: "short" }), null);
    assert.ok(authConfig({ ...base, NEON_AUTH_COOKIE_SECRET: "x".repeat(32) }));
    assert.equal(authConfig({ ...base, SITE_PART: undefined, NEON_AUTH_COOKIE_SECRET: "x".repeat(32) }), null, "never on the public site");
  });

  it("pass on Google sign-in, sign-out and the session only", () => {
    assert.ok(isAllowedAuthCall("POST", ["sign-in", "social"]));
    assert.ok(isAllowedAuthCall("POST", ["sign-out"]));
    assert.ok(isAllowedAuthCall("GET", ["get-session"]));
    for (const p of [["sign-up", "email"], ["sign-in", "email"], ["admin", "list-users"], ["token"], ["reset-password"]]) {
      assert.equal(isAllowedAuthCall("POST", p), false, p.join("/"));
      assert.equal(isAllowedAuthCall("GET", p), false, p.join("/"));
    }
  });
});

describe("admin display", () => {
  it("puts the data label in the column heading", () => {
    const html = renderToStaticMarkup(<DataTable empty="" columns={[{ head: "Level", label: "measured" }]} rows={[{ key: "a", cells: ["—"] }]} />);
    assert.match(html, /Level.*measured/s);
  });

  it("reads page, year and window from the address safely", () => {
    assert.equal(pageNumber("3"), 3);
    for (const bad of ["0", "-1", "1.5", "x", undefined]) assert.equal(pageNumber(bad), 1);
    assert.equal(wholeNumber("2026", null), 2026);
    assert.equal(wholeNumber("2026&x=1", null), null);
  });

  it("formats sizes and durations, and keeps missing missing", () => {
    assert.equal(bytes(1536), "1.5 KB");
    assert.equal(bytes(null), "—");
    assert.equal(duration("2026-07-01T00:00:00Z", "2026-07-01T00:00:12Z"), "12.0 s");
    assert.equal(duration(null, "2026-07-01T00:00:12Z"), "—");
  });
});
