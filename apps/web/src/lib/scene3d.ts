/**
 * The 3D catchment: terrain, every mapped river, the lake at a given level, rain and the dam.
 *
 * Positions are kilometres east and south of the frame's top left corner; heights are metres inside groups that are
 * scaled to kilometres times the height exaggeration, so the dam view can fall back to true scale.
 * The page owns all data; this file only draws what `set` gives it. Files come from models/koyna_model/export_web_scene.py.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { aroundBox, BASEMAPS, boxUv, coverBox, paintTiles, type BasemapKey, type TileBox } from "./basemap.js";

interface GridSpec { cols: number; rows: number; stepM: number; perM: number }
export interface SceneFile {
  widthM: number; heightM: number; cellM: number; mesh: GridSpec; damPatch: GridSpec & { at: [number, number] };
  flood: { baseM: number; stepM: number }; idStep: number; catchment: [number, number, number, number];
  units: { code: string; at: [number, number] }[];
  dam: { a: [number, number]; b: [number, number] }; rivers: [number, number[]][]; borders: number[][];
  /** The Koyna below the dam, metres in the frame. */
  below: number[]; hand: { stepM: number }; mercator: [number[], number[]];
}
export interface DamShape { lengthM: number; topM: number; footM: number; crestM: number; gates: number; gateWidthM: number; gateHeightM: number }
export type ViewName = "all" | "dam" | "top" | "unit";
export interface SceneState {
  levelM: number;
  /** One CSS colour per unit in file order; null shows the plain terrain. */
  tint: (string | null)[] | null;
  /** 24-hour rain per unit in file order, mm; null means no rain is drawn. */
  rainMm: (number | null)[] | null;
  moving: boolean;
  basemap: BasemapKey;
  /** Streams drawn this many metres above their normal bed; 0 is off. */
  handM: number;
  picked: string | null;
}
export interface Scene3D { set(s: SceneState): void; view(v: ViewName, unit?: string): void; zoom(step: number): void; turn(step: number): void; dispose(): void }

const EXAGGERATION = 2.2;
const RIVER_PX = [0, 2, 3.2, 4.6, 5.2, 5.6];
const RAIN_DROPS = 9000;
/** Rain that shows every drop, mm in 24 hours. */
const RAIN_FULL_MM = 160;
const DAM_TOP_WIDTH_M = 12.5, DAM_FACE = 0.74, PIER_M = 3;
const FLIGHT_MS = 1500;

/** Undo the packing in export_web_scene.py: row-wise differences, int16, gzip. Returns metres. */
export function unpackGrid(bytes: ArrayBuffer, g: GridSpec): Float32Array {
  const d = new Int16Array(bytes);
  if (d.length !== g.cols * g.rows) throw new Error("terrain file has the wrong size");
  const out = new Float32Array(d.length);
  for (let r = 0, i = 0; r < g.rows; r++) for (let c = 0, v = 0; c < g.cols; c++, i++) { v += d[i]!; out[i] = v / g.perM; }
  return out;
}

async function bytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function image(url: string): Promise<HTMLImageElement> {
  const im = new Image();
  im.src = url;
  await im.decode();
  return im;
}

function pixels(im: HTMLImageElement): Uint8Array {
  const c = document.createElement("canvas");
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Uint8Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4]!;
  return out;
}

export interface SceneFiles { scene: SceneFile; mesh: Float32Array; patch: Float32Array; flood: Uint8Array; hand: Uint8Array; ids: Uint8Array; cols: number; rows: number; shade: HTMLImageElement }

export async function loadScene(base = "/scene"): Promise<SceneFiles> {
  const [scene, mesh, patch, flood, units, shade, hand] = await Promise.all([
    fetch(`${base}/scene.json`).then((r) => r.json() as Promise<SceneFile>), bytes(`${base}/terrain.bin`), bytes(`${base}/dam.bin`),
    image(`${base}/flood.png`), image(`${base}/units.png`), image(`${base}/shade.webp`), image(`${base}/hand.png`),
  ]);
  return {
    scene, mesh: unpackGrid(mesh, scene.mesh), patch: unpackGrid(patch, scene.damPatch), flood: pixels(flood), hand: pixels(hand), ids: pixels(units),
    cols: flood.naturalWidth, rows: flood.naturalHeight, shade,
  };
}

const COMMON = /* glsl */ `
  uniform sampler2D uFlood; uniform vec2 uSize; uniform float uLevel, uBase, uStep;
  uniform vec2 uDamA, uDamB;
  // The dam holds the water back: nothing just downstream of its crest line is under the lake.
  bool below(vec2 p) {
    vec2 ab = uDamB - uDamA; float len = length(ab); vec2 u = ab / len; vec2 d = p - uDamA;
    float t = dot(d, u), s = dot(d, vec2(-u.y, u.x));
    return s > 0.004 && s < 0.12 && t > -0.06 && t < len + 0.06;
  }
  float floodAt(vec2 p) { return uBase + texture2D(uFlood, p / uSize).r * 255.0 * uStep; }
`;
const TERRAIN_VERT = /* glsl */ `
  ${COMMON}
  varying vec2 vP; varying float vH;
  void main() {
    vec3 q = position; vP = q.xz; vH = q.y;
    if (floodAt(vP) <= uLevel + 0.02 && !below(vP)) q.y = uLevel;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  }
`;
const TERRAIN_FRAG = /* glsl */ `
  ${COMMON}
  uniform sampler2D uShade, uUnits; uniform vec3 uTint[20]; uniform float uPlain, uTime, uIdStep, uPicked, uDark, uNear; uniform vec4 uHole; uniform float uPatch;
  uniform sampler2D uHand, uWide, uFine; uniform float uHandM, uHandStep, uMap, uWideOn, uFineOn, uWideX[6], uWideY[6], uFineX[6], uFineY[6];
  float q6(float k[6], vec2 p) { return k[0] + k[1] * p.x + k[2] * p.y + k[3] * p.x * p.y + k[4] * p.x * p.x + k[5] * p.y * p.y; }
  varying vec2 vP; varying float vH;
  void main() {
    if (uPatch < 0.5 && vP.x > uHole.x && vP.y > uHole.y && vP.x < uHole.z && vP.y < uHole.w) discard;
    vec2 uv = vP / uSize;
    float edge = min(min(vP.x, uSize.x - vP.x), min(vP.y, uSize.y - vP.y));
    float a = smoothstep(0.0, 4.5, min(edge, vP.y < 5.0 ? vP.y * 3.0 : edge));
    if (a < 0.02) discard;
    float shade = texture2D(uShade, uv).r;
    int id = int(floor(texture2D(uUnits, uv).r * 255.0 / uIdStep + 0.5));
    vec3 low = vec3(0.55, 0.66, 0.40), mid = vec3(0.64, 0.72, 0.45), high = vec3(0.80, 0.76, 0.60);
    vec3 natural = mix(low, mid, smoothstep(650.0, 820.0, vH)); natural = mix(natural, high, smoothstep(900.0, 1250.0, vH));
    vec3 col = mix(vec3(0.86, 0.85, 0.82), natural, uNear);
    float lit = 0.30 + 0.95 * shade, on = 0.0;
    if (uMap > 0.5) {
      vec4 m = texture2D(uWide, vec2(q6(uWideX, vP), q6(uWideY, vP))) * uWideOn;
      vec2 k = vec2(q6(uFineX, vP), q6(uFineY, vP)), e = min(k, 1.0 - k);
      float inBox = smoothstep(0.0, 0.06, min(e.x, e.y)) * uFineOn;
      if (inBox > 0.0) { vec4 n = texture2D(uFine, k); m = mix(m, n, inBox * n.a); }
      on = m.a;
      vec3 sheet = m.rgb / max(m.a, 0.01);
      // maps and photographs carry their own light, so the relief is laid on softly; land outside steps back
      if (id == 0) sheet = mix(sheet, vec3(dot(sheet, vec3(0.3, 0.59, 0.11))) * 0.8 + 0.18, 0.38 * (1.0 - uNear));
      else if (uMap < 1.5) sheet = mix(vec3(dot(sheet, vec3(0.3, 0.59, 0.11))), sheet, 1.25) * 1.12;
      col = mix(id > 0 ? natural : col, sheet, on);
      lit = mix(lit, (uMap < 1.5 ? 0.82 : 0.66) + 0.62 * shade, on);
    }
    if (id > 0) {
      if (on < 0.01) col = natural;
      if (uPlain < 0.5 && uTint[id].r >= 0.0) col = mix(col, uTint[id], (1.0 - uNear) * mix(1.0, 0.68, on));
      if (abs(float(id) - uPicked) < 0.5) col = mix(col, vec3(1.0, 0.82, 0.25), mix(0.45, 0.16, on));
    }
    col *= lit;
    float h = texture2D(uHand, uv).r * 255.0 * uHandStep;
    if (uHandM > 0.0 && h <= uHandM) {
      vec3 wet = mix(vec3(0.42, 0.87, 1.0), vec3(0.02, 0.36, 0.86), clamp((uHandM - h) / 8.0, 0.0, 1.0));
      col = mix(vec3(1.0), wet, smoothstep(0.0, 0.35, uHandM - h + 0.05));
    }
    float f = floodAt(vP);
    if (f <= uLevel + 0.02 && !below(vP)) {
      float over = clamp((uLevel - f) / 20.0, 0.0, 1.0);
      // darker where the lake has been at least since 641 m, lighter over land that went under above it
      col = mix(vec3(0.36, 0.70, 0.82), vec3(0.09, 0.40, 0.58), max(over * 0.7, 1.0 - smoothstep(0.3, 1.6, f - uBase)));
      float w = sin(vP.x * 46.0 + uTime * 1.1 + sin(vP.y * 31.0)) * sin(vP.y * 52.0 - uTime * 0.9);
      col += 0.022 * w;
      col = mix(vec3(0.93, 0.97, 0.97), col, smoothstep(0.0, 0.25, uLevel - f + 0.04));
    }
    col *= mix(1.0, 0.72, uDark);
    gl_FragColor = vec4(col, a);
  }
`;
const RAIN_VERT = /* glsl */ `
  attribute vec4 aDrop; attribute float aEnd; uniform float uTime, uTop; uniform float uRain[20];
  varying float vA;
  void main() {
    int unit = int(aDrop.w + 0.5);
    float on = step(fract(aDrop.z * 7.31), uRain[unit]);
    float t = fract(aDrop.z + uTime * 0.75);
    vec3 q = position; q.y += uTop * (1.0 - t) + aEnd * uTop * 0.075; q.x += aEnd * 0.035;
    vA = on * smoothstep(0.0, 0.15, 1.0 - t) * (0.35 + 0.4 * aEnd);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  }
`;
const RAIN_FRAG = /* glsl */ `varying float vA; uniform vec3 uColor; void main() { if (vA < 0.02) discard; gl_FragColor = vec4(uColor, vA); }`;

function gridGeometry(h: Float32Array, g: GridSpec, at: [number, number]): THREE.BufferGeometry {
  const pos = new Float32Array(h.length * 3), idx = new Uint32Array((g.cols - 1) * (g.rows - 1) * 6);
  for (let r = 0, i = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++, i++) {
    pos[i * 3] = (at[0] + c * g.stepM) / 1000; pos[i * 3 + 1] = h[i]!; pos[i * 3 + 2] = (at[1] + r * g.stepM) / 1000;
  }
  for (let r = 0, k = 0; r < g.rows - 1; r++) for (let c = 0; c < g.cols - 1; c++) {
    const a = r * g.cols + c, b = a + g.cols;
    idx[k++] = a; idx[k++] = b; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = b; idx[k++] = b + 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity); // always in view
  return geo;
}

/** Outline in (downstream, height) metres, drawn out along the dam. */
function block(outline: [number, number][], from: number, to: number, material: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: to - from, bevelEnabled: false });
  const m = new THREE.Mesh(geo, material);
  m.position.z = from;
  return m;
}

/** The dam from its published sizes. The face slope and the place of the spillway along the crest are drawn, not surveyed. */
function buildDam(d: DamShape): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshLambertMaterial({ color: "#cfcabb" }), dark = new THREE.MeshLambertMaterial({ color: "#a9a493" });
  const steel = new THREE.MeshLambertMaterial({ color: "#b1382c" }), road = new THREE.MeshLambertMaterial({ color: "#6d6c66" });
  const w = DAM_TOP_WIDTH_M, half = d.lengthM / 2;
  const bay = d.gateWidthM + PIER_M, spill = (bay * d.gates + PIER_M) / 2;
  const foot = (top: number, at: number) => at + (top - d.footM) * DAM_FACE;
  const wall: [number, number][] = [[0, d.footM], [0, d.topM], [w, d.topM], [w, d.topM - 14], [foot(d.topM - 14, w), d.footM]];
  g.add(block(wall, -half, -spill, stone), block(wall, spill, half, stone));
  g.add(block([[-1, d.topM], [-1, d.topM + 1.1], [0, d.topM + 1.1], [0, d.topM]], -half, half, dark), block([[w, d.topM], [w, d.topM + 1.1], [w + 1, d.topM + 1.1], [w + 1, d.topM]], -half, half, dark));
  const ogee: [number, number][] = [[0, d.footM], [0, d.crestM - 2], [2, d.crestM - 0.3], [4.5, d.crestM], [8, d.crestM - 0.9], [13, d.crestM - 4.5], [foot(d.crestM - 4.5, 13), d.footM]];
  g.add(block(ogee, -spill, spill, dark));
  for (let i = 0; i <= d.gates; i++) {
    const z = -spill + i * bay;
    g.add(block([[-1, d.crestM - 14], [-1, d.topM], [w + 5, d.topM], [w + 12, d.crestM - 8], [w + 8, d.crestM - 14]], z, z + PIER_M, stone));
    if (i < d.gates) g.add(block([[3.2, d.crestM], [2.2, d.crestM + d.gateHeightM * 0.5], [3.2, d.crestM + d.gateHeightM], [4.4, d.crestM + d.gateHeightM], [4.4, d.crestM]], z + PIER_M, z + bay, steel));
  }
  g.add(block([[2, d.topM - 0.8], [2, d.topM], [w - 1.5, d.topM], [w - 1.5, d.topM - 0.8]], -spill, spill, road));
  return g;
}

export function createScene(host: HTMLElement, f: SceneFiles, dam: DamShape, labels: Map<string, HTMLElement>, opts: { still: boolean; /** Pixels at each side covered by the numbers on a wide pane. */ inset: number; onPick: (code: string) => void }): Scene3D {
  THREE.ColorManagement.enabled = false; // colours here are plain screen colours
  const { scene: s } = f;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  host.appendChild(renderer.domElement);
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1, 0.05, 600);
  const land = new THREE.Group();
  world.add(land);
  const size = new THREE.Vector2(s.widthM / 1000, s.heightM / 1000);

  const grey = (data: Uint8Array, filter: THREE.MagnificationTextureFilter) => {
    const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, f.cols, f.rows, THREE.RedFormat);
    t.unpackAlignment = 1; t.minFilter = filter as THREE.MinificationTextureFilter; t.magFilter = filter; t.needsUpdate = true;
    return t;
  };
  const zero = () => [0, 0, 0, 0, 0, 0];
  const blank = (): THREE.Texture => { const t = new THREE.CanvasTexture(document.createElement("canvas")); t.flipY = false; return t; };
  const shade = new THREE.Texture(f.shade);
  shade.flipY = false; shade.generateMipmaps = true; shade.anisotropy = renderer.capabilities.getMaxAnisotropy(); shade.needsUpdate = true;

  const p0 = s.damPatch.at.map((v) => v / 1000) as [number, number], side = ((s.damPatch.cols - 1) * s.damPatch.stepM) / 1000;
  const km = (p: readonly [number, number]) => new THREE.Vector2(p[0] / 1000, p[1] / 1000);
  const uniforms = {
    uFlood: { value: grey(f.flood, THREE.LinearFilter) }, uUnits: { value: grey(f.ids, THREE.NearestFilter) }, uShade: { value: shade },
    uSize: { value: size }, uLevel: { value: s.flood.baseM }, uBase: { value: s.flood.baseM }, uStep: { value: s.flood.stepM }, uIdStep: { value: s.idStep },
    uDamA: { value: km(s.dam.a) }, uDamB: { value: km(s.dam.b) }, uTint: { value: Array.from({ length: 20 }, () => new THREE.Color("#ffffff")) },
    uPlain: { value: 1 }, uTime: { value: 0 }, uPicked: { value: -1 }, uDark: { value: 0 }, uNear: { value: 0 },
    uHand: { value: grey(f.hand, THREE.LinearFilter) }, uHandM: { value: 0 }, uHandStep: { value: s.hand.stepM }, uMap: { value: 0 },
    uWide: { value: blank() }, uFine: { value: blank() }, uWideOn: { value: 0 }, uFineOn: { value: 0 },
    uWideX: { value: zero() }, uWideY: { value: zero() }, uFineX: { value: zero() }, uFineY: { value: zero() },
    uHole: { value: new THREE.Vector4(p0[0], p0[1], p0[0] + side, p0[1] + side) },
  };
  const ground = (patch: boolean) => new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uPatch: { value: patch ? 1 : 0 } }, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG, transparent: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  });
  land.add(new THREE.Mesh(gridGeometry(f.mesh, s.mesh, [0, 0]), ground(false)), new THREE.Mesh(gridGeometry(f.patch, s.damPatch, s.damPatch.at), ground(true)));

  /** Ground height in metres at a place in km, from the surface that is drawn there. */
  const bilinear = (h: Float32Array, g: GridSpec, x: number, y: number) => {
    const cx = Math.min(g.cols - 1.001, Math.max(0, (x * 1000) / g.stepM)), cy = Math.min(g.rows - 1.001, Math.max(0, (y * 1000) / g.stepM));
    const c = Math.floor(cx), r = Math.floor(cy), u = cx - c, v = cy - r, i = r * g.cols + c;
    return (h[i]! * (1 - u) + h[i + 1]! * u) * (1 - v) + (h[i + g.cols]! * (1 - u) + h[i + g.cols + 1]! * u) * v;
  };
  const inPatch = (x: number, y: number) => x > p0[0] && y > p0[1] && x < p0[0] + side && y < p0[1] + side;
  const bare = (x: number, y: number) => (inPatch(x, y) ? bilinear(f.patch, s.damPatch, x - p0[0], y - p0[1]) : bilinear(f.mesh, s.mesh, x, y));
  const cell = (x: number, y: number) => Math.min(f.rows - 1, Math.max(0, Math.floor((y * 1000) / s.cellM))) * f.cols + Math.min(f.cols - 1, Math.max(0, Math.floor((x * 1000) / s.cellM)));
  const floodOf = (x: number, y: number) => { const v = f.flood[cell(x, y)]!; return v === 255 ? Infinity : s.flood.baseM + v * s.flood.stepM; };
  const surface = (x: number, y: number) => (floodOf(x, y) <= uniforms.uLevel.value ? uniforms.uLevel.value : bare(x, y));

  // Rivers and borders lie on the ground: cut into short pieces. Pieces are sorted by the level that drowns them,
  // so the lake hides them by shortening the draw count.
  type Piece = { a: [number, number, number]; b: [number, number, number]; d0: number; d1: number; flood: number };
  const drape = (lines: number[][], lift: number): Piece[] => lines.flatMap((c) => {
    const out: Piece[] = [];
    let run = 0;
    for (let i = 0; i + 3 < c.length; i += 2) {
      const [x0, y0, x1, y1] = [c[i]! / 1000, c[i + 1]! / 1000, c[i + 2]! / 1000, c[i + 3]! / 1000];
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / 0.09));
      for (let k = 0; k < n; k++) {
        const pt = (t: number): [number, number, number] => { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; return [x, bare(x, y) + lift, y]; };
        const a = pt(k / n), b = pt((k + 1) / n);
        out.push({ a, b, d0: run, d1: (run += len / n), flood: Math.min(floodOf(a[0], a[2]), floodOf(b[0], b[2])) });
      }
    }
    return out;
  });
  const faraway: LineSegments2[] = []; // too coarse to stand beside the dam
  const drowning: { geo: LineSegmentsGeometry; floods: number[] }[] = [];
  const flows: LineMaterial[] = [];
  const line = (pieces: Piece[], params: ConstructorParameters<typeof LineMaterial>[0], order: number, far = false) => {
    pieces.sort((a, b) => (a.flood === b.flood ? 0 : b.flood - a.flood));
    const geo = new LineSegmentsGeometry();
    geo.setPositions(pieces.flatMap((p) => [...p.a, ...p.b]));
    const dist = new THREE.InstancedInterleavedBuffer(new Float32Array(pieces.flatMap((p) => [p.d0, p.d1])), 2, 1);
    geo.setAttribute("instanceDistanceStart", new THREE.InterleavedBufferAttribute(dist, 1, 0));
    geo.setAttribute("instanceDistanceEnd", new THREE.InterleavedBufferAttribute(dist, 1, 1));
    const mat = new LineMaterial({ transparent: true, depthWrite: false, ...params });
    const mesh = new LineSegments2(geo, mat);
    mesh.frustumCulled = false; mesh.renderOrder = order;
    land.add(mesh);
    if (far) faraway.push(mesh);
    drowning.push({ geo, floods: pieces.map((p) => p.flood) });
    return mat;
  };
  line(drape(s.borders, 16), { color: 0xffffff, linewidth: 1.8, opacity: 0.85 }, 1, true);
  const riverInk: LineMaterial[] = [];
  riverInk.push(line(drape([s.below], 12), { color: 0x1c6fd0, linewidth: 4.2 }, 2, true));
  flows.push(line(drape([s.below], 12), { color: 0xd9f3ff, linewidth: 2.4, dashed: true, dashSize: 0.22, gapSize: 1.1 }, 3, true));
  const orders = [...new Set(s.rivers.map((r) => r[0]))].sort((a, b) => a - b);
  for (const o of orders) {
    const pieces = drape(s.rivers.filter((r) => r[0] === o).map((r) => r[1]), 12), px = RIVER_PX[Math.min(o, RIVER_PX.length - 1)]!;
    riverInk.push(line(pieces, { color: 0x1c6fd0, linewidth: px }, 2));
    flows.push(line(pieces, { color: 0xd9f3ff, linewidth: Math.max(1.2, px * 0.6), dashed: true, dashSize: 0.22, gapSize: 1.1 }, 3));
  }

  // Rain: streaks spread evenly over each sub-basin; a sub-basin shows more of them the more it rains.
  const start = new Float32Array(RAIN_DROPS * 6), drop = new Float32Array(RAIN_DROPS * 8), end = new Float32Array(RAIN_DROPS * 2);
  for (let i = 0, seed = 7; i < RAIN_DROPS;) {
    seed = (seed * 16807) % 2147483647; const px = seed % f.cols;
    seed = (seed * 16807) % 2147483647; const py = seed % f.rows;
    const id = Math.round(f.ids[py * f.cols + px]! / s.idStep);
    if (!id) continue;
    const x = (px * s.cellM) / 1000, y = (py * s.cellM) / 1000, h = bare(x, y), r = (seed % 9973) / 9973;
    for (let e = 0; e < 2; e++) { start.set([x, h, y], (i * 2 + e) * 3); drop.set([x, y, r, id], (i * 2 + e) * 4); end[i * 2 + e] = e; }
    i++;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(start, 3));
  rainGeo.setAttribute("aDrop", new THREE.BufferAttribute(drop, 4));
  rainGeo.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
  const rainUniforms = { uTime: uniforms.uTime, uTop: { value: 1500 }, uRain: { value: new Float32Array(20) }, uColor: { value: new THREE.Color("#eef5ff") } };
  const rain = new THREE.LineSegments(rainGeo, new THREE.ShaderMaterial({ uniforms: rainUniforms, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false }));
  rain.frustumCulled = false; rain.renderOrder = 5; rain.visible = false;
  land.add(rain);

  // Dam: local x downstream, y height in metres, z along the crest
  const A = km(s.dam.a), B = km(s.dam.b), mid = A.clone().add(B).multiplyScalar(0.5), along = B.clone().sub(A).normalize();
  const damBox = buildDam(dam), damSpot = new THREE.Group();
  damBox.scale.set(0.001, 1, 0.001);
  damSpot.position.set(mid.x, 0, mid.y);
  damSpot.rotation.y = Math.atan2(along.x, along.y);
  // after the turn local z runs along the crest; local x must point downstream (-along.y, along.x)
  if (Math.cos(damSpot.rotation.y) * -along.y - Math.sin(damSpot.rotation.y) * along.x < 0) damBox.rotation.y = Math.PI;
  damSpot.add(damBox);
  land.add(damSpot, new THREE.HemisphereLight(0xffffff, 0x8d8a80, 2.1));
  const sun = new THREE.DirectionalLight(0xfff6e0, 1.9);
  sun.position.set(-1, 1.1, 0.9);
  world.add(sun);

  let exaggeration = EXAGGERATION;
  const setExaggeration = (v: number) => { exaggeration = v; uniforms.uNear.value = (EXAGGERATION - v) / (EXAGGERATION - 1); for (const m of faraway) m.visible = v > 1.3; land.scale.set(1, v / 1000, 1); land.updateMatrixWorld(true); };
  setExaggeration(EXAGGERATION);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = 1.42; controls.minDistance = 0.6; controls.maxDistance = 260;
  controls.enableZoom = false; controls.zoomToCursor = true;
  renderer.domElement.style.touchAction = "pan-y"; // a page with a map must still scroll on a phone
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  const wheel = (e: WheelEvent) => { controls.enableZoom = e.ctrlKey || e.metaKey; };
  const fingers = (e: TouchEvent) => { controls.enableZoom = e.touches.length > 1; };
  renderer.domElement.addEventListener("wheel", wheel, { capture: true, passive: true });
  renderer.domElement.addEventListener("touchstart", fingers, { capture: true, passive: true });

  const [cx0, cy0, cx1, cy1] = s.catchment.map((v) => v / 1000) as [number, number, number, number];
  const centre = new THREE.Vector3((cx0 + cx1) / 2, (700 * EXAGGERATION) / 1000, (cy0 + cy1) / 2);
  const wideTheta = () => (camera.aspect > 1.15 ? -0.62 : -0.25);
  type Pose = { target: THREE.Vector3; offset: THREE.Spherical; z: number };
  /** Nearest distance from which the whole catchment fits the pane. */
  const fit = (phi: number, theta: number): number => {
    const corners = s.units.flatMap((u) => [[u.at[0] / 1000, u.at[1] / 1000]]).concat([[cx0, (cy0 * 3 + cy1) / 4], [cx1, cy1], [(cx0 + cx1) / 2, cy0], [(cx0 * 2 + cx1) / 3, cy1], [cx1, (cy0 + cy1) / 2]]);
    const probe = camera.clone(), v = new THREE.Vector3();
    const w = host.clientWidth, free = w > 1000 ? 0.93 - (2 * opts.inset) / w : 0.93;
    let lo = 20, hi = 400;
    for (let i = 0; i < 18; i++) {
      const d = (lo + hi) / 2;
      probe.position.setFromSpherical(new THREE.Spherical(d, phi, theta)).add(centre); probe.lookAt(centre); probe.updateMatrixWorld(); probe.updateProjectionMatrix();
      const ok = corners.every((c) => { v.set(c[0]!, 1.6, c[1]!).project(probe); return Math.abs(v.x) < free && v.y < 0.82 && v.y > (opts.inset ? -0.58 : -0.94); });
      if (ok) hi = d; else lo = d;
    }
    return hi;
  };
  const pose = (v: ViewName, unit?: string): Pose => {
    const u = v === "unit" ? s.units.find((x) => x.code === unit) : undefined;
    if (u) {
      const x = u.at[0] / 1000, y = u.at[1] / 1000;
      return { target: new THREE.Vector3(x, (surface(x, y) * 1.6) / 1000, y), offset: new THREE.Spherical(camera.aspect < 1 ? 34 : 24, 0.92, wideTheta()), z: 1.6 };
    }
    if (v === "dam") return { target: new THREE.Vector3(mid.x, 0.632, mid.y), offset: new THREE.Spherical(camera.aspect < 1 ? 2.9 : 1.7, 1.15, Math.atan2(-along.y, along.x) + 0.35), z: 1 };
    const wide = camera.aspect > 1.15;
    const phi = v === "top" ? 0.02 : wide ? 0.86 : 0.72, theta = v === "top" ? (wide ? -Math.PI / 2 : 0) : wideTheta();
    return { target: centre.clone(), offset: new THREE.Spherical(fit(phi, theta), phi, theta), z: EXAGGERATION };
  };
  let flight: { from: Pose; to: Pose; t0: number } | null = null;
  let current: ViewName = "all", touched = false;
  const apply = (p: Pose) => {
    setExaggeration(p.z); controls.target.copy(p.target);
    camera.position.setFromSpherical(p.offset).add(p.target); camera.lookAt(p.target);
    camera.near = Math.max(0.02, p.offset.radius / 60); camera.far = p.offset.radius * 6 + 120; camera.updateProjectionMatrix();
  };
  const here = (): Pose => ({ target: controls.target.clone(), offset: new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), z: exaggeration });
  const fly = (to: Pose) => {
    if (opts.still) { flight = null; apply(to); controls.update(); ask(); return; }
    const from = here();
    while (to.offset.theta - from.offset.theta > Math.PI) to.offset.theta -= 2 * Math.PI;
    while (to.offset.theta - from.offset.theta < -Math.PI) to.offset.theta += 2 * Math.PI;
    flight = { from, to, t0: performance.now() }; ask();
  };
  controls.addEventListener("start", () => { touched = true; flight = null; });
  controls.addEventListener("change", () => { ask(); settle(); });

  // Labels are HTML on top of the picture: sharp text, and buttons that a keyboard can reach.
  const anchors = new Map<string, [number, number]>();
  for (const u of s.units) anchors.set(u.code, [u.at[0] / 1000, u.at[1] / 1000]);
  anchors.set("dam", [mid.x, mid.y]);
  const v3 = new THREE.Vector3();
  const heightAt = (key: string, x: number, y: number) => (key === "dam" ? dam.topM : surface(x, y));
  function place() {
    const w = host.clientWidth, h = host.clientHeight;
    for (const [key, el] of labels) {
      const at = anchors.get(key);
      if (!at) continue;
      const top = heightAt(key, at[0], at[1]);
      v3.set(at[0], (top * exaggeration) / 1000, at[1]);
      let hidden = false;
      for (let i = 1; i < 26 && !hidden; i++) {
        const t = (i / 26) ** 2, x = v3.x + (camera.position.x - v3.x) * t, z = v3.z + (camera.position.z - v3.z) * t;
        if (x < 0 || z < 0 || x > size.x || z > size.y) break;
        hidden = (surface(x, z) * exaggeration) / 1000 > v3.y + 0.16 * exaggeration + (camera.position.y - v3.y) * t;
      }
      v3.project(camera);
      const off = v3.z > 1 || Math.abs(v3.x) > 1.02 || Math.abs(v3.y) > 1.02;
      el.style.visibility = off ? "hidden" : "visible";
      el.style.opacity = hidden ? "0.35" : "1";
      el.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px)`;
      el.style.zIndex = String(Math.round((1 - v3.z) * 1e5));
    }
  }

  // Basemap: one sheet of tiles for the whole frame and a finer one that follows the camera once it rests.
  let basemap: BasemapKey = "relief", sheets = new AbortController(), detail = new AbortController(), fineBox = "", rest = 0;
  const sheet = async (b: TileBox, spec: (typeof BASEMAPS)[number], signal: AbortSignal, fine: boolean) => {
    const canvas = document.createElement("canvas");
    const got = await paintTiles(spec.url, b, canvas, signal);
    if (signal.aborted || got === 0) return;
    const t = new THREE.CanvasTexture(canvas);
    t.flipY = false; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const [x, y] = boxUv(s.mercator, b), u = uniforms;
    (fine ? u.uFine : u.uWide).value.dispose();
    if (fine) { u.uFine.value = t; u.uFineX.value = x; u.uFineY.value = y; u.uFineOn.value = 1; } else { u.uWide.value = t; u.uWideX.value = x; u.uWideY.value = y; u.uWideOn.value = 1; }
    ask();
  };
  const WIDE_ZOOM = 12;
  const refine = () => {
    const spec = BASEMAPS.find((b) => b.key === basemap)!;
    if (!spec.url || flight) return;
    const d = camera.position.distanceTo(controls.target);
    const mpp = (2 * Math.tan((camera.fov * Math.PI) / 360) * d * 1000) / Math.max(1, host.clientHeight);
    const b = aroundBox(s.mercator, controls.target.x, controls.target.z, mpp, spec.max), key = `${basemap} ${b.z} ${b.x} ${b.y}`;
    if (b.z <= WIDE_ZOOM) { uniforms.uFineOn.value = 0; fineBox = ""; return; }
    if (key === fineBox) return;
    fineBox = key; detail.abort(); detail = new AbortController();
    void sheet(b, spec, detail.signal, true);
  };
  const settle = () => { window.clearTimeout(rest); rest = window.setTimeout(refine, 350); };
  const lay = (key: BasemapKey) => {
    if (key === basemap) return;
    basemap = key; sheets.abort(); detail.abort(); sheets = new AbortController(); fineBox = "";
    const spec = BASEMAPS.find((b) => b.key === key)!;
    uniforms.uMap.value = key === "relief" ? 0 : key === "imagery" ? 1 : 2; uniforms.uWideOn.value = 0; uniforms.uFineOn.value = 0;
    for (const m of riverInk) m.color.set(key === "imagery" ? 0x59c8ff : 0x1c6fd0);
    if (!spec.url) return;
    void sheet(coverBox(s.mercator, WIDE_ZOOM, 0, 0, size.x, size.y), spec, sheets.signal, false);
    settle();
  };

  let state: SceneState | null = null, frame = 0, seen = true, level = 0, last = performance.now(), wantLevel = 0;
  const ask = () => { if (!frame && seen) frame = requestAnimationFrame(draw); };
  function applyLevel(v: number) {
    level = v; uniforms.uLevel.value = v;
    for (const d of drowning) { let lo = 0, hi = d.floods.length; while (lo < hi) { const m = (lo + hi) >> 1; if (d.floods[m]! > v) lo = m + 1; else hi = m; } d.geo.instanceCount = lo; }
  }
  function draw(now: number) {
    frame = 0;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (state?.moving) { uniforms.uTime.value += dt; for (const m of flows) m.dashOffset -= dt * 0.55; }
    let busy = !!state?.moving;
    if (level !== wantLevel) {
      const gap = wantLevel - level;
      applyLevel(opts.still || Math.abs(gap) < 0.02 ? wantLevel : level + gap * Math.min(1, dt * 7)); busy = true;
    }
    if (flight) {
      const t = Math.min(1, (now - flight.t0) / FLIGHT_MS), k = t * t * (3 - 2 * t), { from, to } = flight;
      const mix = (a: number, b: number) => a + (b - a) * k;
      apply({
        target: from.target.clone().lerp(to.target, k), z: mix(from.z, to.z),
        offset: new THREE.Spherical(Math.exp(mix(Math.log(from.offset.radius), Math.log(to.offset.radius))), mix(from.offset.phi, to.offset.phi), mix(from.offset.theta, to.offset.theta)),
      });
      if (t >= 1) { flight = null; settle(); }
      busy = true;
    } else if (controls.update()) busy = true;
    renderer.render(world, camera);
    place();
    if (busy) ask();
  }

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (!touched) { flight = null; apply(pose(current)); }
    ask();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  const io = new IntersectionObserver(([e]) => { seen = !!e?.isIntersecting; last = performance.now(); ask(); });
  io.observe(host);

  // A tap (not a drag) picks the sub-basin under it.
  let down: [number, number] | null = null;
  const press = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
  const release = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const b = renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), camera);
    const { origin: o, direction: d } = ray.ray;
    for (let t = camera.near, step = camera.position.distanceTo(controls.target) / 500; t < camera.far; t += step) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (x < 0 || z < 0 || x > size.x || z > size.y || y > (surface(x, z) * exaggeration) / 1000) continue;
      const id = Math.round(f.ids[cell(x, z)]! / s.idStep);
      if (id) opts.onPick(s.units[id - 1]!.code);
      return;
    }
  };
  renderer.domElement.addEventListener("pointerdown", press);
  renderer.domElement.addEventListener("pointerup", release);

  resize();
  return {
    set(next) {
      const first = !state;
      state = next; wantLevel = Math.max(s.flood.baseM + 0.4, next.levelM); // a little above the flat survey surface, so it is all water
      if (first) applyLevel(wantLevel);
      lay(next.basemap); uniforms.uHandM.value = next.handM;
      uniforms.uPlain.value = next.tint ? 0 : 1;
      // grey is "no figure"; an empty colour leaves the ground as it is
      next.tint?.forEach((c, i) => { const u = uniforms.uTint.value[i + 1]!; if (c === "") u.setRGB(-1, 0, 0); else u.set(c ?? "#d9d9d4"); });
      uniforms.uPicked.value = next.picked ? s.units.findIndex((u) => u.code === next.picked) + 1 : -1;
      uniforms.uDark.value = document.documentElement.dataset.theme === "dark" ? 1 : 0;
      rain.visible = next.moving && !!next.rainMm?.some((v) => (v ?? 0) > 0);
      next.rainMm?.forEach((v, i) => { rainUniforms.uRain.value[i + 1] = Math.min(1, (v ?? 0) / RAIN_FULL_MM); });
      last = performance.now();
      ask();
    },
    view(v, unit) { current = v; touched = v === "unit"; fly(pose(v, unit)); },
    zoom(step) { const p = here(); p.offset.radius = Math.min(controls.maxDistance, Math.max(controls.minDistance, p.offset.radius * 0.7 ** step)); touched = true; fly(p); },
    turn(step) { const p = here(); p.offset.theta += step * (Math.PI / 6); touched = true; fly(p); },
    dispose() {
      cancelAnimationFrame(frame); seen = false; window.clearTimeout(rest); sheets.abort(); detail.abort(); ro.disconnect(); io.disconnect(); controls.dispose();
      world.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose(); });
      for (const t of [uniforms.uFlood, uniforms.uUnits, uniforms.uShade, uniforms.uHand, uniforms.uWide, uniforms.uFine]) t.value.dispose();
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
