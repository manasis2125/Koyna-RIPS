// Bundle the function into Vercel's Build Output format, so `vercel deploy --prebuilt` needs no monorepo setup.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const out = new URL(".vercel/output/", root);
const fn = new URL("functions/ffs.func/", out);

await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL("src/index.ts", root))],
  outfile: fileURLToPath(new URL("index.mjs", fn)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
});
const json = (name, base, value) => writeFile(new URL(name, base), JSON.stringify(value, null, 2));
await json("config.json", out, { version: 3 });
await json(".vc-config.json", fn, {
  runtime: "nodejs22.x",
  handler: "index.mjs",
  launcherType: "Nodejs",
  // Mumbai. CWC refuses connections from other clouds' servers (issue 14); do not move without testing.
  regions: ["bom1"],
  maxDuration: 60,
});
