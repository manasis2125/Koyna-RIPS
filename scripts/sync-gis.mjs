/**
 * Copy the web-ready GIS assets from the git-ignored `data/gis/web` tree into
 * `apps/web/public/gis`, where Next.js can serve them in development.
 *
 * Why a copy instead of importing: the GeoJSON is ~1.2 MB and belongs to the
 * data tree, not the source tree. Production must serve it from R2/CDN
 * (`NEXT_PUBLIC_GIS_BASE_URL`), so the app never bundles it into the Vercel
 * deployment. This script exists so local development has something to fetch.
 */
import { cp, mkdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const from = path.join(root, "data", "gis", "web");
const to = path.join(root, "apps", "web", "public", "gis");

const FILES = [
  "koyna_subbasins.geojson",
  "koyna_streams.geojson",
  "koyna_catchment.geojson",
  "koyna_reaches.geojson",
  "summary.json",
];

const EXTRA_FILES = [
  { src: path.join(root, "data", "gis", "delineation", "koyna_units_v2.geojson"), destName: "koyna_units_v2.geojson" },
];

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

if (!(await exists(from))) {
  console.error(`GIS source not found: ${from}`);
  console.error("Run the GIS delineation first; nothing is fabricated in its place.");
  process.exit(1);
}

await mkdir(to, { recursive: true });

let copied = 0;
for (const file of FILES) {
  const src = path.join(from, file);
  if (!(await exists(src))) {
    console.warn(`skip ${file} (not present)`);
    continue;
  }
  await cp(src, path.join(to, file));
  copied++;
}
for (const item of EXTRA_FILES) {
  if (!(await exists(item.src))) {
    console.warn(`skip ${item.destName} (not present)`);
    continue;
  }
  await cp(item.src, path.join(to, item.destName));
  copied++;
}

console.log(`copied ${copied} file(s) → ${path.relative(root, to)}`);
