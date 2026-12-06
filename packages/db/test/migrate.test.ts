import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { planMigrations, readMigrations, type MigrationFile } from "../src/migrate.js";

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "mig-"));
  for (const [n, s] of Object.entries(files)) writeFileSync(join(dir, n), s);
  return dir;
}

test("readMigrations sorts by version and checksums file text", () => {
  const dir = fixture({ "0002_b.sql": "select 2;", "0001_a.sql": "select 1;" });
  try {
    const m = readMigrations(dir);
    assert.deepEqual(m.map((f) => f.version), ["0001", "0002"]);
    assert.equal(m[0].name, "0001_a.sql");
    assert.equal(m[0].checksum, createHash("sha256").update("select 1;").digest("hex"));
  } finally { rmSync(dir, { recursive: true }); }
});

test("readMigrations rejects bad names and duplicate versions", () => {
  const cases: [Record<string, string>, RegExp][] = [
    [{ "1_a.sql": "x" }, /invalid migration file name/],
    [{ "0001-A.sql": "x" }, /invalid migration file name/],
    [{ "0001_a.sql": "x", "0001_b.sql": "y" }, /duplicate migration version 0001/],
  ];
  for (const [files, re] of cases) {
    const dir = fixture(files);
    try { assert.throws(() => readMigrations(dir), re); } finally { rmSync(dir, { recursive: true }); }
  }
});

test("checksum is identical for CRLF and LF text", () => {
  const a = fixture({ "0001_a.sql": "select 1;\nselect 2;\n" });
  const b = fixture({ "0001_a.sql": "select 1;\r\nselect 2;\r\n" });
  try {
    assert.equal(readMigrations(a)[0].checksum, readMigrations(b)[0].checksum);
  } finally { rmSync(a, { recursive: true }); rmSync(b, { recursive: true }); }
});

const mk = (version: string, sql: string): MigrationFile => ({
  version, name: `${version}_x.sql`, sql, checksum: createHash("sha256").update(sql).digest("hex"),
});
const files = [mk("0001", "a"), mk("0002", "b")];

test("planMigrations returns pending files", () => {
  assert.equal(planMigrations(files, []).length, 2);
  assert.deepEqual(planMigrations(files, [{ version: "0001", checksum: files[0].checksum }]).map((f) => f.version), ["0002"]);
  assert.deepEqual(planMigrations(files, files.map((f) => ({ version: f.version, checksum: f.checksum }))), []);
});

test("planMigrations throws on checksum drift or missing file", () => {
  assert.throws(() => planMigrations(files, [{ version: "0001", checksum: "deadbeef" }]), /0001/);
  assert.throws(() => planMigrations(files, [{ version: "0009", checksum: "x" }]), /0009.*no file/);
});
