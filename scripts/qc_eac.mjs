// QC of the Elevation–Area–Capacity table.
// Usage: node scripts/qc_eac.mjs [path/to/eac.csv]
// Physics check: dV/dh must equal the water-spread area A(h).
// Units: area km² × height m = 1e6 m³ = 1 MCM, so ΔV[MCM] ≈ mean(A)[km²] × Δh[m].
import { readFileSync } from "node:fs";

const file = process.argv[2] ?? "data/reference/koyna_eac.csv";
const rows = readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",").map(Number)).map(([h, v, a]) => ({ h, v, a }));

const issues = [];
const steps = [];
for (let i = 1; i < rows.length; i++) {
  const p = rows[i - 1], c = rows[i];
  const dh = +(c.h - p.h).toFixed(4);
  if (Math.abs(dh - 0.05) > 1e-6) issues.push(`irregular step at ${c.h}: dh=${dh}`);
  if (c.v <= p.v) issues.push(`capacity not increasing at ${c.h}`);
  if (c.a <= p.a) issues.push(`area not increasing at ${c.h}`);
  const slope = (c.v - p.v) / dh;            // implied area from capacity, km²
  const aMean = (c.a + p.a) / 2;              // tabulated area, km²
  steps.push({ h0: p.h, h1: c.h, slope, aMean, ratio: slope / aMean });
}

const f = (x, d = 3) => x.toFixed(d);
console.log(`rows=${rows.length}  range=${rows[0].h}–${rows.at(-1).h} m  ` +
  `capacity=${rows[0].v}–${rows.at(-1).v} MCM  area=${rows[0].a}–${rows.at(-1).a} km²`);
console.log(`structural issues: ${issues.length ? issues.join("; ") : "none"}`);

// Integrate area → capacity and compare with tabulated capacity
let vInt = rows[0].v, maxGap = { gap: 0 };
for (let i = 1; i < rows.length; i++) {
  vInt += ((rows[i].a + rows[i - 1].a) / 2) * (rows[i].h - rows[i - 1].h);
  const gap = rows[i].v - vInt;
  if (Math.abs(gap) > Math.abs(maxGap.gap)) maxGap = { h: rows[i].h, gap };
}
console.log(`\nCapacity integrated from area: ${f(vInt, 1)} MCM at top vs table ${rows.at(-1).v} ` +
  `(diff ${f(rows.at(-1).v - vInt, 1)} MCM, ${f(100 * (rows.at(-1).v - vInt) / rows.at(-1).v, 1)}%)`);

console.log("\nBy 2.5 m band: implied area dV/dh vs tabulated area (ratio 1.00 = consistent)");
console.log("band            dV/dh km²   A km²    ratio min/mean/max");
for (let lo = 622.5; lo < 659.5; lo += 2.5) {
  const b = steps.filter((s) => s.h0 >= lo - 1e-9 && s.h0 < lo + 2.5 - 1e-9);
  if (!b.length) continue;
  const m = (k) => b.reduce((s, x) => s + x[k], 0) / b.length;
  const r = b.map((x) => x.ratio);
  console.log(`${f(lo, 1)}–${f(Math.min(lo + 2.5, 659.4), 1)}   ${f(m("slope"), 1).padStart(8)}  ${f(m("aMean"), 1).padStart(7)}   ` +
    `${f(Math.min(...r), 2)} / ${f(m("ratio"), 2)} / ${f(Math.max(...r), 2)}`);
}

// Local roughness: jump in dV/dh between consecutive steps (km²)
const jumps = steps.slice(1).map((s, i) => ({ h: s.h0, jump: s.slope - steps[i].slope, slope: s.slope, a: s.aMean }))
  .sort((x, y) => Math.abs(y.jump) - Math.abs(x.jump)).slice(0, 10);
console.log("\nLargest step-to-step jumps in dV/dh (non-smooth capacity):");
for (const j of jumps) console.log(`  at ${f(j.h, 2)} m: jump ${f(j.jump, 1)} km² (dV/dh=${f(j.slope, 1)}, A=${f(j.a, 1)})`);

// Area smoothness: second difference
const d2 = rows.slice(2).map((r, i) => r.a - 2 * rows[i + 1].a + rows[i].a);
console.log(`\nArea 2nd-difference range: ${f(Math.min(...d2), 4)} … ${f(Math.max(...d2), 4)} km² (near-constant ⇒ fitted/smoothed curve)`);

// What a gauge error means for back-calculated inflow
for (const h of [630, 645, 657.9]) {
  const r = rows.reduce((b, x) => (Math.abs(x.h - h) < Math.abs(b.h - h) ? x : b));
  console.log(`1 cm/day level error at ${r.h} m (A=${r.a} km²) ⇒ ${f(r.a * 0.01 * 1e6 / 86400, 1)} m³/s inflow error`);
}
