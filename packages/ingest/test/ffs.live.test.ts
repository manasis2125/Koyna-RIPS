import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { ingestFfs, type Fetcher } from "../src/index.js";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL is not set; skipping live ingest tests";

// Far-past dates so the test never collides with real readings.
const T1 = "1960-01-01T08:00:00";
const T2 = "1960-01-02T08:00:00";
const fetcherOf = (v: number): Fetcher => async () => ({
  records: [
    { time: T1, code: "HHS", value: v, qcFlag: "raw" },
    { time: T2, code: "HHS", value: 600, qcFlag: "raw" },
  ],
  skipped: 0,
});

test("ingest is idempotent and appends changes", { skip }, async () => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const runIds: number[] = [];
  try {
    const a = await ingestFfs(client, { codes: ["HHS"], fetcher: fetcherOf(601) });
    runIds.push(a.runId);
    assert.equal(a.counts.inserted, 2);
    const b = await ingestFfs(client, { codes: ["HHS"], fetcher: fetcherOf(601) });
    runIds.push(b.runId);
    assert.equal(b.counts.inserted, 0, "second identical run inserts 0");
    assert.equal(b.counts.unchanged, 2);
    const c = await ingestFfs(client, { codes: ["HHS"], fetcher: fetcherOf(602) });
    runIds.push(c.runId);
    assert.equal(c.counts.inserted, 1, "changed value inserts a new row");
    const rows = await client.query(
      "select value from obs.reading where station_id = '032-UKDPUNE' and code = 'HHS' and obs_time = '1960-01-01T08:00:00+05:30' order by ingested_at desc",
    );
    assert.deepEqual(rows.rows.map((r) => r.value), [602, 601]);
  } finally {
    await client.query("delete from obs.reading where station_id = '032-UKDPUNE' and obs_time < '1961-01-01'");
    if (runIds.length) await client.query("delete from ops.ingest_run where id = any($1::bigint[])", [runIds]);
    await client.end();
  }
});
