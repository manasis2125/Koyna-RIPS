/** What the 3D map plays: each run is a list of steps, and each step carries every number shown around the map. Runs in the browser. */
import hand from "@/data/hand.json";
import map from "@/data/map.json";
import monsoon from "@/data/monsoon-rain.json";
import { DECIMALS, formatDay, formatDayTick, num } from "./format.js";
import type { Range } from "./forecast.js";
import { at, MAPPED_FROM_M, type LakeModel } from "./lake.js";
import { catchmentMean, monsoonFrames } from "./rain.js";
import { unpack, type Series } from "./series.js";

export type RunKey = "now" | "forecast" | "monsoon" | "fill" | "streams";
export type GaugeKind = "measured" | "derived" | "forecast" | "missing" | "chosen";
export interface Gauge { key: string; label: string; value: number | null; digits: number; unit: string; kind: GaugeKind; note: string; signed?: boolean }
export interface Step {
  title: string; text: string;
  /** Level the lake is drawn at; `known` is false when that day has no reading. */
  levelM: number; known: boolean;
  mm: Record<string, number | null> | null; handM: number; gauges: Gauge[];
}
export interface Now {
  day: string; level: number; change: number | null; below: number; pct: number | null;
  inflow: number | null; inflowKind: "measured" | "derived"; inflowNote: string; release: number | null; releaseNote: string;
  rain: { day: string; value: number } | null; season: { total: number; since: string } | null;
  evaporation: { day: string; mcm: number } | null;
}
export interface Ahead { day: string; inflow: number | null; inflowRange: Range | null; rain: number | null; rainRange: Range | null; evaporation: number | null; held: number | null; none: number | null; mm: Record<string, number | null> | null }
export interface RunInput { now: Now | null; ahead: Ahead[]; release: number | null; series: Series | null; gauge: { day: string; value: number | null }[]; lake: LakeModel }

export const MONSOON_YEAR = monsoon.start.slice(0, 4);
export const CATCHMENT_KM2 = map.units.reduce((s, u) => s + u.areaKm2, 0);
export const HAND = hand as { stages: number[]; total: number[]; units: Record<string, number[]>; meta: { catchment_km2: number; official_km2: number; reaches: number; stream_km: number } };
/** Equal steps of water, so the level climbs fast in the narrow valley and slowly once the lake is wide. */
const FILL_STEPS = 90, STREAM_STEP_M = 0.25, STREAM_MAX_M = 10;
export const STEP_MS: Record<RunKey, number> = { now: 0, forecast: 1900, monsoon: 300, fill: 110, streams: 170 };
export const RUN_LABEL: Record<RunKey, string> = { now: "Now", forecast: "Next days", monsoon: `Monsoon ${MONSOON_YEAR}`, fill: "Fill the lake", streams: "Raise the streams" };

const g = (key: string, label: string, value: number | null, digits: number, unit: string, kind: GaugeKind, note: string, signed = false): Gauge =>
  ({ key, label, value, digits, unit, kind: value === null ? "missing" : kind, note, ...(signed ? { signed } : {}) });

const pctOf = (lake: LakeModel, level: number | null) => {
  const s = level === null ? null : at(lake.points, level, (p) => p.storage);
  return s === null ? null : (s / lake.liveAtFull) * 100;
};
/** Level at which the lake holds a storage. */
export function levelFor(lake: LakeModel, storage: number): number {
  const p = lake.points, i = p.findIndex((x) => x.storage >= storage);
  if (i <= 0) return i < 0 ? p.at(-1)!.level : p[0]!.level;
  const a = p[i - 1]!, b = p[i]!;
  return a.level + ((b.level - a.level) * (storage - a.storage)) / (b.storage - a.storage);
}

function nowGauges(n: Now, last: Ahead | undefined): Gauge[] {
  const ahead = last ? last.held ?? last.none : null;
  return [
    g("level", "Lake level", n.level, DECIMALS.level, "m", "measured", `${num(Math.abs(n.below), DECIMALS.level)} m ${n.below >= 0 ? "below" : "above"} full`),
    g("change", "Rise or fall in a day", n.change, DECIMALS.level, "m", "measured", n.change === null ? "No reading the day before" : n.change < 0 ? "Falling" : n.change > 0 ? "Rising" : "Steady", true),
    g("full", "Of full live storage", n.pct, 0, "%", "derived", "From the level and the storage curve"),
    g("ahead", last ? `Level on ${formatDayTick(last.day)}` : "Forecast level", ahead, DECIMALS.level, "m", "forecast", ahead === null ? "No current level forecast" : last!.held === null ? "If nothing is released" : "If the last release continues"),
    g("inflow", "Coming in", n.inflow, DECIMALS.flow, "m³/s", n.inflowKind, n.inflowNote),
    g("release", "Released", n.release, DECIMALS.flow, "m³/s", "measured", n.releaseNote),
    g("rain", "Rain at the dam", n.rain?.value ?? null, DECIMALS.rain, "mm", "measured", n.season ? `In a day. ${num(n.season.total)} mm since ${formatDayTick(n.season.since)}` : "No gauge record"),
    g("evaporation", "Lake evaporation", n.evaporation?.mcm ?? null, DECIMALS.tmc, "million m³", "derived", n.evaporation ? `In a day, ${formatDayTick(n.evaporation.day)}` : "Not worked out yet"),
  ];
}

function forecastSteps(x: RunInput): Step[] {
  let before = x.now?.level ?? null, shown = before ?? MAPPED_FROM_M;
  return x.ahead.map((f) => {
    const level = f.held ?? f.none, held = f.held !== null, change = level !== null && before !== null ? level - before : null;
    before = level;
    shown = level ?? shown;
    const range = (r: Range | null, d: number) => (r ? `8 in 10 runs: ${num(r.p10, d)} to ${num(r.p90, d)}` : "No range for this run");
    return {
      title: formatDay(f.day), text: "Forecast, not a warning", levelM: shown, known: level !== null, mm: f.mm, handM: 0,
      gauges: [
        g("level", "Lake level", level, DECIMALS.level, "m", "forecast", held ? "If the last release continues" : "If nothing is released"),
        g("change", "Rise or fall in a day", change, DECIMALS.level, "m", "forecast", "From the day before", true),
        g("full", "Of full live storage", pctOf(x.lake, level), 0, "%", "forecast", "From that level"),
        g("ahead", "Level, no release", f.none, DECIMALS.level, "m", "forecast", "All gates closed"),
        g("inflow", "Coming in", f.inflow, DECIMALS.flow, "m³/s", "forecast", range(f.inflowRange, DECIMALS.flow)),
        g("release", "Released", x.release, DECIMALS.flow, "m³/s", "measured", "Last reading, taken to continue"),
        g("rain", "Rain, whole catchment", f.rain, DECIMALS.rain, "mm", "forecast", range(f.rainRange, DECIMALS.rain)),
        g("evaporation", "Lake evaporation", f.evaporation, DECIMALS.rain, "mm", "forecast", "In a day"),
      ],
    };
  });
}

function monsoonSteps(x: RunInput): Step[] {
  const days = new Map((x.series ? unpack(x.series) : []).map((d) => [d.day, d])), dam = new Map(x.gauge.map((r) => [r.day, r.value]));
  let drawn = MAPPED_FROM_M, before: number | null = null, total = 0, missed = 0;
  return monsoonFrames(monsoon).map((f) => {
    const d = days.get(f.day), level = d?.level ?? null, inflow = d?.inflow ?? d?.derived ?? null;
    const change = level !== null && before !== null ? level - before : null;
    before = level; drawn = level ?? drawn;
    if (inflow === null) missed++; else total += (inflow * 86_400) / 1e6;
    return {
      title: formatDay(f.day), text: "Replay, not today", levelM: drawn, known: level !== null, mm: f.mm, handM: 0,
      gauges: [
        g("level", "Lake level", level, DECIMALS.level, "m", "measured", "That morning"),
        g("change", "Rise or fall in a day", change, DECIMALS.level, "m", "measured", "From the day before", true),
        g("full", "Of full live storage", pctOf(x.lake, level), 0, "%", "derived", "From the level and the storage curve"),
        g("total", "Come in since 1 June", days.size ? total : null, 0, "million m³", "derived", missed ? `${missed} days without a figure left out` : "Sum of the daily inflow"),
        g("inflow", "Coming in", inflow, 0, "m³/s", d?.inflow == null ? "derived" : "measured", "Daily mean"),
        g("release", "Released", d?.release ?? null, 0, "m³/s", "measured", "Without the western powerhouses"),
        g("rain", "Rain, whole catchment", catchmentMean(f, map.units), DECIMALS.rain, "mm", "derived", "ECMWF rain, scaled to this catchment"),
        g("gauge", "Rain at the dam", dam.get(f.day) ?? null, DECIMALS.rain, "mm", "measured", "Gauge reading"),
      ],
    };
  });
}

export function fillStep(lake: LakeModel, level: number, reading: Now | null): Step {
  const get = (pick: Parameters<typeof at<LakeModel["points"][number]>>[2]) => at(lake.points, level, pick);
  const storage = get((p) => p.storage), official = get((p) => p.official), now = reading && Math.abs(reading.level - level) < 0.005;
  return {
    title: `${num(level, DECIMALS.level)} m`, text: now ? `Lake level on ${formatDay(reading.day)}, measured` : "A level you chose, not today’s", levelM: level, known: true, mm: null, handM: 0,
    gauges: [
      g("level", "Lake level", level, DECIMALS.level, "m", now ? "measured" : "chosen", `${num(Math.abs(lake.marks.full - level), DECIMALS.level)} m ${level <= lake.marks.full ? "below" : "above"} full`),
      g("storage", "Live storage", storage, 0, "million m³", "derived", "From the storage curve"),
      g("full", "Of full live storage", pctOf(lake, level), 0, "%", "derived", "From the storage curve"),
      g("spread", "Lake spread", official ?? get((p) => p.area), 1, "km²", "derived", official === null ? "Our curve, outside the official table" : "Official table"),
      g("mapped", "Spread on this map", at(lake.spread, level, (p) => p.area), 1, "km²", "derived", "Terrain model, reads higher"),
      g("spill", "Most the gates could pass", get((p) => p.spill), 0, "m³/s", "derived", `All ${lake.dam.gates} fully open`),
      g("outlet", "Most the outlet could pass", get((p) => p.outlet), 0, "m³/s", "derived", "At the foot of the dam"),
      g("room", "Room left to full", storage === null ? null : Math.max(0, lake.liveAtFull - storage), 0, "million m³", "derived", "Water it can still hold back"),
    ],
  };
}

const stageArea = (values: number[], h: number): number => {
  const s = HAND.stages, i = s.findIndex((v) => v >= h);
  if (i <= 0) return i === 0 ? (values[0]! * h) / s[0]! : values.at(-1)!;
  return values[i - 1]! + ((values[i]! - values[i - 1]!) * (h - s[i - 1]!)) / (s[i]! - s[i - 1]!);
};
export const flooded = (code: string | null, h: number): number => (h <= 0 ? 0 : stageArea(code ? HAND.units[code]! : HAND.total, h));

function streamSteps(x: RunInput): Step[] {
  return Array.from({ length: STREAM_MAX_M / STREAM_STEP_M + 1 }, (_, i) => {
    const h = i * STREAM_STEP_M, land = flooded(null, h);
    const worst = map.units.map((u) => ({ name: u.name, share: (flooded(u.code, h) / u.areaKm2) * 100, km2: flooded(u.code, h) })).sort((a, b) => b.share - a.share)[0]!;
    return {
      title: `Streams ${num(h, DECIMALS.level)} m up`, text: "What if, not a forecast", levelM: x.now?.level ?? x.lake.marks.full, known: true, mm: null, handM: h,
      gauges: [
        g("stage", "Streams above normal", h, DECIMALS.level, "m", "chosen", "The same rise in every stream"),
        g("land", "Land under water", land, 1, "km²", "derived", "Beside the streams, lake left out"),
        g("share", "Of the catchment", (land / CATCHMENT_KM2) * 100, 1, "%", "derived", `Of ${num(CATCHMENT_KM2)} km²`),
        g("worst", "Hardest hit", h ? worst.share : null, 1, "%", "derived", h ? `of ${worst.name} under water` : "No stream is up yet"),
        ...(x.now ? nowGauges(x.now, x.ahead.at(-1)).filter((v) => ["level", "inflow", "release", "rain"].includes(v.key)) : []),
      ],
    };
  });
}

export function stepsFor(run: RunKey, x: RunInput): Step[] {
  if (run === "forecast") return forecastSteps(x);
  if (run === "monsoon") return monsoonSteps(x);
  if (run === "streams") return streamSteps(x);
  if (run === "fill") {
    const lo = at(x.lake.points, MAPPED_FROM_M, (p) => p.storage)!, hi = x.lake.points.at(-1)!.storage;
    return Array.from({ length: FILL_STEPS + 1 }, (_, i) => fillStep(x.lake, levelFor(x.lake, lo + ((hi - lo) * i) / FILL_STEPS), x.now));
  }
  return x.now
    ? [{ title: formatDay(x.now.day), text: "Last CWC reading, 08:00 IST", levelM: x.now.level, known: true, mm: null, handM: 0, gauges: nowGauges(x.now, x.ahead.at(-1)) }]
    : [{ title: "No reading", text: "The lake is drawn at its full level", levelM: x.lake.marks.full, known: false, mm: null, handM: 0, gauges: [] }];
}
