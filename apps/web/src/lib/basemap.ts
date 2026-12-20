/** Map pictures laid over the terrain. Tiles come straight from the provider to the visitor's browser; nothing is stored. */
export const BASEMAPS = [
  { key: "imagery", label: "Satellite", max: 18, url: "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", credit: "Imagery © Esri, Maxar, Earthstar Geographics and the GIS user community" },
  { key: "topo", label: "Topographic", max: 18, url: "https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", credit: "Map © Esri, HERE, Garmin, FAO, NOAA, USGS, OpenStreetMap contributors and the GIS user community" },
  { key: "osm", label: "OpenStreetMap", max: 18, url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", credit: "Map © OpenStreetMap contributors (ODbL)" },
  { key: "relief", label: "Relief", max: 0, url: "", credit: "Relief drawn from the Copernicus 30 m terrain model" },
] as const;
export type BasemapKey = (typeof BASEMAPS)[number]["key"];
export const TILE_PX = 256;
/** Metres per pixel at zoom 0 in the middle of the catchment, 17.65° N. */
const RES0 = 149_180;

export interface TileBox { z: number; x: number; y: number; nx: number; ny: number }
/** A quadratic in km east and km south of the frame's corner: constant, e, s, es, e², s². */
export type Quadratic = readonly number[];
export const quad = (q: Quadratic, e: number, s: number): number => q[0]! + q[1]! * e + q[2]! * s + q[3]! * e * s + q[4]! * e * e + q[5]! * s * s;

/** The tiles that cover a rectangle of the frame, km. */
export function coverBox(merc: readonly Quadratic[], z: number, e0: number, s0: number, e1: number, s1: number): TileBox {
  const n = 2 ** z, xs = [], ys = [];
  for (const [e, s] of [[e0, s0], [e1, s0], [e0, s1], [e1, s1]] as const) { xs.push(quad(merc[0]!, e, s) * n); ys.push(quad(merc[1]!, e, s) * n); }
  const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys));
  return { z, x, y, nx: Math.floor(Math.max(...xs)) - x + 1, ny: Math.floor(Math.max(...ys)) - y + 1 };
}

/** A square of tiles around a place, at a zoom where one tile pixel is about one screen pixel. */
export function aroundBox(merc: readonly Quadratic[], e: number, s: number, metresPerPx: number, max: number, side = 6): TileBox {
  const z = Math.min(max, Math.max(0, Math.round(Math.log2(RES0 / metresPerPx)))), n = 2 ** z;
  return { z, x: Math.round(quad(merc[0]!, e, s) * n - side / 2), y: Math.round(quad(merc[1]!, e, s) * n - side / 2), nx: side, ny: side };
}

/** The same quadratics, giving 0 to 1 across a box of tiles. Subtracting here, in doubles, keeps the shader exact. */
export function boxUv(merc: readonly Quadratic[], b: TileBox): [number[], number[]] {
  const n = 2 ** b.z;
  const one = (q: Quadratic, at: number, count: number) => q.map((v, i) => (v * n - (i === 0 ? at : 0)) / count);
  return [one(merc[0]!, b.x, b.nx), one(merc[1]!, b.y, b.ny)];
}

/** Draws a box of tiles on one canvas. Missing tiles stay transparent, so the relief shows there. Returns how many came. */
export async function paintTiles(url: string, b: TileBox, canvas: HTMLCanvasElement, signal: AbortSignal): Promise<number> {
  canvas.width = b.nx * TILE_PX; canvas.height = b.ny * TILE_PX;
  const g = canvas.getContext("2d")!;
  const jobs = Array.from({ length: b.nx * b.ny }, (_, i) => async () => {
    const im = new Image(), dx = i % b.nx, dy = Math.floor(i / b.nx);
    im.crossOrigin = "anonymous";
    im.src = url.replace("{z}", String(b.z)).replace("{x}", String(b.x + dx)).replace("{y}", String(b.y + dy));
    await im.decode();
    if (!signal.aborted) g.drawImage(im, dx * TILE_PX, dy * TILE_PX);
  });
  return (await Promise.allSettled(jobs.map((j) => j()))).filter((r) => r.status === "fulfilled").length;
}
