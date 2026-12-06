import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestFfs, toIsoIst, windowStart, type Db, type Fetcher } from "../src/index.js";

interface Call { sql: string; params?: unknown[] }
function fakeDb() {
  const calls: Call[] = [];
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("insert into ops.ingest_run")) return { rows: [{ id: 7 }] as T[] };
      if (sql.includes("insert into obs.reading")) return { rows: (params![0] as string[]).map((t) => ({ obs_time: new Date(t) })) as T[] };
      return { rows: [] as T[] };
    },
  };
  return { db, calls };
}
const rec = (time: string, value: number | null = 1) => ({ time, code: "X", value, qcFlag: "raw" as const });
const okFetcher: Fetcher = async () => ({ records: [rec("2026-12-01T08:00:00")], skipped: 0 });

test("toIsoIst appends IST offset", () => {
  assert.equal(toIsoIst("2026-12-01T08:00:00"), "2026-12-01T08:00:00+05:30");
});

test("windowStart is IST midnight 10 days back", () => {
  assert.equal(windowStart(new Date("2026-12-06T20:00:00Z"), 10), "2026-11-27T00:00:00");
});

test("opens and closes a run", async () => {
  const { db, calls } = fakeDb();
  const r = await ingestFfs(db, { codes: ["HHS"], fetcher: okFetcher });
  assert.equal(r.status, "ok");
  assert.equal(r.runId, 7);
  assert.ok(calls[0]!.sql.includes("insert into ops.ingest_run"));
  const upd = calls[calls.length - 1]!;
  assert.ok(upd.sql.includes("update ops.ingest_run"));
  assert.equal(upd.params![2], "ok");
  assert.deepEqual(JSON.parse(upd.params![4] as string), r.counts);
  assert.deepEqual(calls.filter((c) => c.sql === "begin" || c.sql === "commit").map((c) => c.sql), ["begin", "commit"]);
});

test("dedupes within one batch", async () => {
  const { db, calls } = fakeDb();
  const f: Fetcher = async () => ({ records: [rec("2026-12-01T08:00:00", 1), rec("2026-12-01T08:00:00", 2)], skipped: 0 });
  const r = await ingestFfs(db, { codes: ["HHS"], fetcher: f });
  const ins = calls.find((c) => c.sql.includes("insert into obs.reading"))!;
  assert.deepEqual(ins.params![0], ["2026-12-01T08:00:00+05:30"]);
  assert.deepEqual(ins.params![1], [2]);
  assert.equal(r.counts.fetched, 2);
  assert.equal(r.counts.inserted, 1);
});

test("one failing code fails the run but keeps the others", async () => {
  const { db, calls } = fakeDb();
  const f: Fetcher = async (code) => {
    if (code === "FIN") throw new Error("HTTP 500");
    return okFetcher(code, {});
  };
  const r = await ingestFfs(db, { codes: ["HHS", "FIN", "STR"], fetcher: f });
  assert.equal(r.status, "failed");
  assert.ok(r.errors[0]!.includes("FIN"));
  assert.equal(calls.filter((c) => c.sql.includes("insert into obs.reading")).length, 2);
  assert.equal(calls[calls.length - 1]!.params![2], "failed");
});

test("days lists affected IST dates", async () => {
  const { db } = fakeDb();
  const f: Fetcher = async () => ({
    records: [rec("2026-12-03T08:00:00"), rec("2026-12-01T08:00:00"), rec("2026-12-03T09:00:00")],
    skipped: 1,
  });
  const r = await ingestFfs(db, { codes: ["HHS"], fetcher: f });
  assert.deepEqual(r.counts.days, ["2026-12-01", "2026-12-03"]);
  assert.equal(r.counts.skipped, 1);
});
