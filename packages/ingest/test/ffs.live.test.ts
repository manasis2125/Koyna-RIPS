import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { ingestFfs, type Fetcher } from "../src/index.js";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL is not set; skipping live ingest tests";

// Far-past dates (HHS, IST) so the test never collides with real readings.
const T1 = "1960-01-01T08:00:00";
const T2 = "1960-01-02T08:00:00";
const fetcherOf = (v: number): Fetcher => async () => ({
  records: [
    { time: T1, code: "HHS", value: v, qcFlag: "raw" },
    { time: T2, code: "HHS", value: 600, qcFlag: "raw" },
  ],
  skipped: 0,
});

let client: pg.Client;
const runIds: number[] = [];
const cleanRows = () =>
  client.query(
    "delete from obs.reading where station_id = '032-UKDPUNE' and code = 'HHS' and obs_time = any($1::timestamptz[])",
    [[`${T1}+05:30`, `${T2}+05:30`]],
  );

before(async () => {
  if (skip) return;
  client = new pg.Client({ connectionString: url });
  await client.connect();
  await cleanRows();
});

after(async () => {
  if (skip) return;
  try {
    await cleanRows();
    if (runIds.length) await client.query("delete from ops.ingest_run where id = any($1::bigint[])", [runIds]);
  } finally {
    await client.end();
  }
});

const run = async (v: number) => {
  const r = await ingestFfs(client, { codes: ["HHS"], fetcher: fetcherOf(v) });
  runIds.push(r.runId);
  return r;
};

test("second identical run inserts 0", { skip }, async () => {
  const a = await run(601);
  assert.equal(a.counts.inserted, 2);
  const b = await run(601);
  assert.equal(b.counts.inserted, 0);
  assert.equal(b.counts.unchanged, 2);
});

test("changed value inserts a new row, view shows it", { skip }, async () => {
  const c = await run(602);
  assert.equal(c.counts.inserted, 1);
  const rows = await client.query(
    "select value from obs.reading where station_id = '032-UKDPUNE' and code = 'HHS' and obs_time = $1::timestamptz order by ingested_at desc",
    [`${T1}+05:30`],
  );
  assert.deepEqual(rows.rows.map((r) => r.value), [602, 601]);
  const view = await client.query("select level_m from api.reservoir_daily where day = '1960-01-01'");
  assert.equal(view.rows[0]?.level_m, 602);
});
