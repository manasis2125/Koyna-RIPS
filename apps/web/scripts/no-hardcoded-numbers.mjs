#!/usr/bin/env node
/**
 * Fails if a .tsx file under the given root (default: src) contains a numeric literal.
 * Every figure on the site must come from the API; named constants (thresholds, ranges, chart geometry)
 * live in src/lib/*.ts. Allowed in .tsx: 0, 1, numbers inside className strings, comments, files under test/.
 * Drawing code (SVG coordinates) opts out with a first line `// no-literals: <reason>`; such files are listed in
 * the output so the exception stays visible, and must still take every data figure as a prop.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "..", "src"));
const SKIP_DIRS = new Set(["test", "node_modules", ".next"]);

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) yield* walk(path.join(dir, e.name)); }
    else if (e.name.endsWith(".tsx")) yield path.join(dir, e.name);
  }
}

/** Blank out a match but keep newlines so line numbers stay right. */
const blank = (m) => m.replace(/[^\n]/g, " ");

/** Blank string literals inside every `className={...}` expression (ternaries, templates), up to its matching brace. */
function stripClassExpressions(src) {
  const out = src.split("");
  const re = /className=\{/g;
  for (let m; (m = re.exec(src)); ) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < src.length && depth > 0) {
      const c = src[i];
      if (c === '"' || c === "'" || c === "`") {
        const end = src.indexOf(c, i + 1);
        if (end < 0) break;
        for (let k = i + 1; k < end; k++) if (out[k] !== "\n") out[k] = " ";
        i = end + 1;
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") depth--;
      i++;
    }
  }
  return out.join("");
}

function strip(src) {
  const noComments = src
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, (m, p) => p + blank(m.slice(p.length)));
  return stripClassExpressions(noComments.replace(/className=(?:"[^"]*"|'[^']*')/g, blank));
}

const NUM = /(?<![\w$.#])(?:\d[\d_]*\.?\d*(?:e[+-]?\d+)?|\.\d+)(?!\w)/gi;
const ALLOWED = new Set(["0", "1"]);

let failures = 0;
let files = 0;
const exempt = [];
for (const file of walk(root)) {
  files++;
  const src = readFileSync(file, "utf8");
  // Style primitives (shadcn/ui): only class names and layout, never data.
  if (path.relative(root, file).split(path.sep).join("/").startsWith("components/ui/")) continue;
  if (/^\/\/ no-literals: \S/.test(src)) {
    exempt.push(path.relative(root, file));
    continue;
  }
  const lines = strip(src).split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(NUM)) {
      if (ALLOWED.has(m[0].replace(/\.$/, ""))) continue;
      failures++;
      console.log(`${path.relative(process.cwd(), file)}:${i + 1}: numeric literal ${m[0]}`);
    }
  });
}

if (failures > 0) {
  console.log(`no-hardcoded-numbers: ${failures} literal(s) found. Move named constants to src/lib/*.ts; figures must come from the API.`);
  process.exit(1);
}
console.log(`no-hardcoded-numbers: OK (${files} .tsx file(s) scanned; drawing files exempt: ${exempt.join(", ") || "none"})`);
