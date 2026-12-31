import assert from "node:assert/strict";
import { test } from "node:test";
import { findProblems, getData, snapshot, syncIssue, type Api, type Issue, type Problem, type Snapshot } from "../health-check.js";

const at = (s: string) => new Date(`${s}:00Z`);

/** A healthy system on 31 December, as the API shows it at `now`. */
function healthy(over: Partial<NonNullable<Snapshot["api"]>> = {}): Snapshot {
  return {
    api: {
      levels: [{ day: "2026-12-30", level_m: 651.2 }, { day: "2026-12-31", level_m: 651.1 }],
      fetches: [{ source: "cwc-ffs:backfill:HHS", last_ok_at: "2026-12-19T10:00:00Z" }, { source: "cwc-ffs", last_ok_at: "2026-12-31T13:20:30Z" }],
      forecast: { run: { model_run_utc: "2026-12-31T00:00:00.000Z" }, inflow: [{ range: { p10: 0, p50: 1, p90: 2 } }] },
      ...over,
    },
  };
}
const keys = (s: Snapshot, now: string) => findProblems(s, at(now)).map((p) => p.key);
const run = (day: string, range: unknown) => ({ run: { model_run_utc: `${day}T00:00:00.000Z` }, inflow: [{ range }, { range }] });
const freshFetch = (now: string) => [{ source: "cwc-ffs", last_ok_at: at(now).toISOString() }];

test("a healthy system has no problems", () => {
  assert.deepEqual(keys(healthy(), "2026-12-31T13:25"), []);
});

test("the lake level may be 50 hours old, counted from 08:00 IST; a day without a level does not count", () => {
  const levels = [{ day: "2026-12-29", level_m: 651.3 }, { day: "2026-12-31", level_m: null }];
  const at49 = "2026-12-31T04:29", at50 = "2026-12-31T04:31";
  const forecast = run("2026-12-30", {});
  assert.deepEqual(keys(healthy({ levels, forecast, fetches: freshFetch(at49) }), at49), []);
  assert.deepEqual(keys(healthy({ levels, forecast, fetches: freshFetch(at50) }), at50), ["level_old"]);
  assert.deepEqual(keys(healthy({ levels: [] }), "2026-12-31T13:25"), ["level_old"]);
});

test("the fetch alert needs more than 3 hours without a good hourly run; a backfill does not count", () => {
  assert.deepEqual(keys(healthy(), "2026-12-31T16:20"), []);
  assert.deepEqual(keys(healthy(), "2026-12-31T16:21"), ["fetch_stopped"]);
  const fetches = [{ source: "cwc-ffs:backfill:HHS", last_ok_at: "2026-12-31T13:00:00Z" }];
  assert.deepEqual(keys(healthy({ fetches }), "2026-12-31T13:25"), ["fetch_stopped"]);
});

test("today's forecast is due at 09:00 UTC, before that yesterday's is enough", () => {
  const forecast = run("2026-12-30", {});
  const k = (now: string) => keys(healthy({ forecast, fetches: freshFetch(now) }), now);
  assert.deepEqual(k("2026-12-31T08:59"), []);
  assert.deepEqual(k("2026-12-31T09:20"), ["no_forecast"]);
  assert.deepEqual(keys(healthy({ forecast: null }), "2026-12-31T13:25"), ["no_forecast"]);
  // A forecast two days old is a problem at any hour.
  assert.deepEqual(keys(healthy({ forecast: run("2026-12-29", {}), fetches: freshFetch("2026-12-31T03:20") }), "2026-12-31T03:20"), ["no_forecast"]);
});

test("the range is due at 13:00 UTC and stays missed until the next day's forecast", () => {
  const k = (now: string) => keys(healthy({ forecast: run("2026-12-31", null), fetches: freshFetch(now) }), now);
  assert.deepEqual(k("2026-12-31T09:20"), []);
  assert.deepEqual(k("2026-12-31T13:20"), ["no_range"]);
  assert.deepEqual(k("2027-01-01T03:20"), ["no_range"]);
});

test("an API without an answer is the only problem reported", async () => {
  const s = await snapshot("https://x.test", at("2026-12-31T13:25"), async () => { throw new Error("HTTP 500"); });
  const [p, ...rest] = findProblems(s, at("2026-12-31T13:25"));
  assert.equal(rest.length, 0);
  assert.equal(p?.key, "api_down");
  assert.match(p!.text, /HTTP 500/);
});

test("getData tries three times", async () => {
  let n = 0;
  const wait = async () => undefined;
  const flaky = (async () => (++n < 3 ? new Response("", { status: 502 }) : Response.json({ data: [1] }))) as typeof fetch;
  assert.deepEqual(await getData("https://x.test", flaky, wait), [1]);
  await assert.rejects(getData("https://x.test", (async () => new Response("", { status: 503 })) as typeof fetch, wait), /HTTP 503/);
});

/** GitHub with one issue list; records every write. */
function fakeGithub(issues: Issue[]) {
  const writes: { method: string; path: string; body: Record<string, unknown> }[] = [];
  const api: Api = async (method, path, body) => {
    if (method === "GET") return issues;
    writes.push({ method, path, body: body as Record<string, unknown> });
    return {};
  };
  return { api, writes };
}
const now = at("2026-12-31T13:25");
const level: Problem = { key: "level_old", text: "Level is old." };
const noRun: Problem = { key: "no_forecast", text: "No forecast." };
const bot = { login: "github-actions[bot]" };
const openIssue = (k: string): Issue => ({ number: 7, body: `x\n<!-- koyna-alert:${k} -->`, user: bot });

test("syncIssue does nothing when all is fine, and opens one assigned issue on a problem", async () => {
  const g = fakeGithub([]);
  assert.equal(await syncIssue(g.api, [], now, "owner"), "healthy");
  assert.equal(g.writes.length, 0);
  assert.equal(await syncIssue(g.api, [level], now, "owner"), "opened");
  assert.equal(g.writes.length, 1);
  assert.equal(g.writes[0]!.path, "/issues");
  assert.deepEqual(g.writes[0]!.body.assignees, ["owner"]);
  assert.deepEqual(g.writes[0]!.body.labels, ["alert"]);
  assert.match(String(g.writes[0]!.body.body), /<!-- koyna-alert:level_old -->/);
});

test("syncIssue comments only when the problems change", async () => {
  const same = fakeGithub([openIssue("level_old,no_forecast")]);
  assert.equal(await syncIssue(same.api, [noRun, level], now, "owner"), "still open");
  assert.deepEqual(same.writes.map((w) => w.method), ["PATCH"]);
  const changed = fakeGithub([openIssue("level_old")]);
  assert.equal(await syncIssue(changed.api, [level, noRun], now, "owner"), "updated");
  assert.deepEqual(changed.writes.map((w) => w.path), ["/issues/7", "/issues/7/comments"]);
});

test("syncIssue closes its issue when all is fine, and never touches one written by a person", async () => {
  const g = fakeGithub([openIssue("level_old")]);
  assert.equal(await syncIssue(g.api, [], now, "owner"), "closed");
  assert.equal(g.writes.at(-1)!.body.state, "closed");
  const person = fakeGithub([{ ...openIssue("level_old"), user: { login: "someone" } }]);
  assert.equal(await syncIssue(person.api, [], now, "owner"), "healthy");
  assert.equal(person.writes.length, 0);
});
