import { test } from "node:test";
import assert from "node:assert/strict";
import { ingestFfs, safeErrorTag, safeMessage, toIsoIst, windowStart, type Db, type Fetcher } from "../src/index.js";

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
const rec = (time: string, value: number | null = 1, code = "HHS") => ({ time, code, value, qcFlag: "raw" as "raw" | "validated" });
const okFetcher: Fetcher = async (code) => ({ records: [rec("2026-12-01T08:00:00", 1, code)], skipped: 0 });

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
  assert.equal(calls.filter((c) => c.sql === "begin" || c.sql === "commit" || c.sql === "rollback").length, 0);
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

const insertOf = (calls: Call[]) => calls.find((c) => c.sql.includes("insert into obs.reading"))!;

test("NULL value and qcFlag are passed through", async () => {
  const { db, calls } = fakeDb();
  const f: Fetcher = async () => ({
    records: [
      { time: "2026-12-01T08:00:00", code: "HHS", value: null, qcFlag: "raw" },
      { time: "2026-12-02T08:00:00", code: "HHS", value: 5, qcFlag: "validated" },
    ],
    skipped: 0,
  });
  await ingestFfs(db, { codes: ["HHS"], fetcher: f });
  const ins = insertOf(calls);
  assert.deepEqual(ins.params![1], [null, 5]);
  assert.deepEqual(ins.params![2], ["raw", "validated"]);
});

test("a record with a different code is skipped and counted", async () => {
  const { db, calls } = fakeDb();
  const f: Fetcher = async () => ({
    records: [rec("2026-12-01T08:00:00", 1, "HHS"), rec("2026-12-02T08:00:00", 2, "STR")],
    skipped: 1,
  });
  const r = await ingestFfs(db, { codes: ["HHS"], fetcher: f });
  assert.deepEqual(insertOf(calls).params![0], ["2026-12-01T08:00:00+05:30"]);
  assert.equal(r.counts.skipped, 2);
});

test("error text is capped and URLs are stripped", async () => {
  const { db, calls } = fakeDb();
  const f: Fetcher = async () => {
    throw new Error("bad https://example.org/x?a=1&b=2 " + "z".repeat(1000));
  };
  const r = await ingestFfs(db, { codes: ["FIN"], fetcher: f });
  assert.ok(!r.errors[0]!.includes("http"));
  assert.ok(r.errors[0]!.length <= "FIN: ".length + 300);
  assert.ok(!(calls[calls.length - 1]!.params![3] as string).includes("example.org"));
  assert.ok(safeMessage(new Error("x".repeat(500))).length === 300);
});

test("a failing closing update throws with the original errors", async () => {
  const { db } = fakeDb();
  const failing: Db = {
    query: (sql, params) => (sql.includes("update ops.ingest_run") ? Promise.reject(new Error("conn lost")) : db.query(sql, params)),
  };
  const f: Fetcher = async () => {
    throw new Error("HTTP 500");
  };
  await assert.rejects(ingestFfs(failing, { codes: ["FIN"], fetcher: f }), /FIN: HTTP 500/);
});

test("records the run under a custom source, default cwc-ffs", async () => {
  const a = fakeDb();
  await ingestFfs(a.db, { codes: ["HHS"], fetcher: okFetcher });
  assert.deepEqual(a.calls[0]!.params, ["cwc-ffs"]);
  const b = fakeDb();
  await ingestFfs(b.db, { codes: ["HHS"], fetcher: okFetcher, source: "cwc-ffs:backfill:HHS" });
  assert.deepEqual(b.calls[0]!.params, ["cwc-ffs:backfill:HHS"]);
});

test("safeMessage and safeErrorTag strip postgres:// and postgresql:// URLs", () => {
  for (const url of ["postgres://rifs:pw@ep-x.neon.tech/db?sslmode=require", "postgresql://rifs:pw@host:5432/db", "HTTPS://Example.org/x"]) {
    const m = safeMessage(new Error(`connect failed ${url} after 3 tries`));
    assert.equal(m, "connect failed [url] after 3 tries");
    assert.ok(!safeErrorTag({ code: `E ${url}` }).includes("pw"));
    assert.ok(!safeErrorTag({ name: url }).includes("://"));
  }
});

test("safeErrorTag returns code, else name, else Error", () => {
  assert.equal(safeErrorTag(Object.assign(new Error("host db.example"), { code: "ENOTFOUND" })), "ENOTFOUND");
  assert.equal(safeErrorTag(new TypeError("secret")), "TypeError");
  assert.equal(safeErrorTag("str"), "Error");
  assert.equal(safeErrorTag(null), "Error");
});

test("by default stores the daily codes and the telemetry codes, telemetry rain without a unit", async () => {
  const { db, calls } = fakeDb();
  const r = await ingestFfs(db, { fetcher: okFetcher });
  assert.equal(r.status, "ok");
  const ins = calls.filter((c) => c.sql.includes("insert into obs.reading"));
  assert.deepEqual(ins.map((c) => c.params![4]), ["HHS", "STR", "FIN", "FOL", "FOU", "MPS", "HHT", "IPC", "MPM", "BAT"]);
  const unit = Object.fromEntries(ins.map((c) => [c.params![4], c.params![5]]));
  assert.equal(unit.HHT, "m");
  assert.equal(unit.IPC, null);
  assert.equal(unit.MPM, null);
});
