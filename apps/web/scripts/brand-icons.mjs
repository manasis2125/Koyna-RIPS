/**
 * Builds the app icons and share images from the logo SVGs in docs/assets/brand/.
 * Run after changing the logo: `node apps/web/scripts/brand-icons.mjs`. The PNGs are committed, so a build never
 * depends on fonts or image tools on the build machine.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..", "..", "..");
const brand = path.join(root, "docs", "assets", "brand");
const web = path.join(root, "apps", "web");

const logo = readFileSync(path.join(brand, "logo.svg"));
/** Square-cornered copy for icons the system rounds or masks itself (Android maskable, iOS home screen). */
const logoSquare = Buffer.from(logo.toString().replaceAll('rx="14"', 'rx="0"'));

const png = (svg, size) => sharp(svg, { density: Math.ceil((72 * size) / 64) }).resize(size, size).png();

/** Full-bleed square icon; the artwork stays inside the central 80 % safe zone of a maskable icon. */
const square = (size) => png(logoSquare, size).removeAlpha();

/** A wide share card: logo, name, one line on what it is, the disclaimer. Never a live figure. */
function card(width, height) {
  const s = height / 630;
  const font = `"Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#0b2632"/>
    <text x="${Math.round(420 * s)}" y="${Math.round(270 * s)}" fill="#e9f1f4" font-family='${font}' font-weight="700" font-size="${Math.round(84 * s)}">Koyna RIFS</text>
    <text x="${Math.round(424 * s)}" y="${Math.round(340 * s)}" fill="#bcd3da" font-family='${font}' font-size="${Math.round(34 * s)}">Koyna Dam reservoir: level, inflow</text>
    <text x="${Math.round(424 * s)}" y="${Math.round(385 * s)}" fill="#bcd3da" font-family='${font}' font-size="${Math.round(34 * s)}">and the 4-day inflow forecast</text>
    <text x="${Math.round(424 * s)}" y="${Math.round(470 * s)}" fill="#f2a541" font-family='${font}' font-size="${Math.round(24 * s)}">Independent academic project · not an official warning</text>
  </svg>`;
  return { svg: Buffer.from(svg), logoSize: Math.round(300 * s), left: Math.round(80 * s), top: Math.round((height - 300 * s) / 2) };
}

async function shareImage(width, height, file) {
  const c = card(width, height);
  const mark = await png(logo, c.logoSize).toBuffer();
  await sharp(c.svg).composite([{ input: mark, left: c.left, top: c.top }]).png().toFile(file);
}

mkdirSync(path.join(web, "public", "icons"), { recursive: true });
await png(logo, 192).toFile(path.join(web, "public", "icons", "icon-192.png"));
await png(logo, 512).toFile(path.join(web, "public", "icons", "icon-512.png"));
await square(512).toFile(path.join(web, "public", "icons", "maskable-512.png"));
await square(180).toFile(path.join(web, "src", "app", "apple-icon.png"));
await shareImage(1200, 630, path.join(web, "src", "app", "opengraph-image.png"));
await shareImage(1280, 640, path.join(brand, "social-preview.png"));
console.log("brand icons written");
