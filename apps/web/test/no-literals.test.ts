import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const script = path.resolve(import.meta.dirname, "../scripts/no-hardcoded-numbers.mjs");
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function scan(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "koyna-nolit-"));
  dirs.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), body);
  }
  return spawnSync(process.execPath, [script, root], { encoding: "utf8" });
}

describe("no-hardcoded-numbers script", () => {
  it("no-hardcoded-numbers script fails on a literal", () => {
    const r = scan({ "src/components/Bad.tsx": "export const Bad = () => <p>650.3 m</p>;\n" });
    assert.equal(r.status, 1);
    assert.match(r.stdout + r.stderr, /650\.3/);
  });
  it("fails on a number in a JSX expression or prop", () => {
    assert.equal(scan({ "src/a.tsx": "export const A = () => <circle r={3} />;\n" }).status, 1);
  });
  it("a drawing file opts out only with a reason on its first line, and is listed", () => {
    const ok = scan({ "src/Chart.tsx": "// no-literals: chart geometry\nexport const W = 720;\n" });
    assert.equal(ok.status, 0, ok.stdout);
    assert.match(ok.stdout, /Chart\.tsx/);
    assert.equal(scan({ "src/Chart.tsx": "// no-literals:\nexport const W = 720;\n" }).status, 1);
    assert.equal(scan({ "src/Chart.tsx": "export const W = 720;\n// no-literals: late\n" }).status, 1);
  });
  it("allows 0, 1, className numbers, comments and files under test/", () => {
    const r = scan({
      "src/ok.tsx": [
        "// 26 h threshold lives in lib",
        'export const Ok = ({ xs }: { xs: number[] }) => <div className="p-4 w-[720px] gap-2" data-i={xs[0]} >{xs.length - 1}<h2 className={`mt-6 ${"x"}`}>t</h2><i className={xs ? "px-1.5 py-0.5" : "gap-2"} /></div>;',
        "",
      ].join("\n"),
      "test/fixture.tsx": "export const n = 650.3;\n",
      "src/lib/consts.ts": "export const N = 650.3;\n",
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
});
