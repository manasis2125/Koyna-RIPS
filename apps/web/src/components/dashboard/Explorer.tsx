// no-literals: player steps and class indices
"use client";

import { FlatMap } from "@/components/dashboard/FlatMap";
import { LakePanel } from "@/components/dashboard/LakePanel";
import { DamPopup, UnitPopup } from "@/components/dashboard/Popup";
import { Roll } from "@/components/dashboard/Roll";
import { LevelGauge, TankGauge } from "@/components/dashboard/Staff";
import { TerrainView } from "@/components/dashboard/TerrainView";
import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import map from "@/data/map.json";
import { type BasemapKey } from "@/lib/basemap";
import { DECIMALS, num, signed } from "@/lib/format";
import { MAPPED_FROM_M } from "@/lib/lake";
import { LAYER_TEXT, layerClass, layerEdges, LAYERS, RAIN_CLASSES, rainClass, type LayerKey } from "@/lib/rain";
import { fillStep, RUN_LABEL, STEP_MS, stepsFor, type Gauge, type RunInput, type RunKey } from "@/lib/runs";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

/** Screen colours of the classes for the 3D map; the same steps as --rain-0 to --rain-6 in the light theme. */
const RAMP = ["#f1f2f6", "#dcdff3", "#bcc0ea", "#9495dc", "#6c67c8", "#493fa8", "#2a2076"];
type MapUnit = (typeof map.units)[number];
const STATIC_LAYERS = LAYERS.filter((l) => l.key !== "rain");

function Tile({ g }: { g: Gauge }) {
  return (
    <div className="gauge">
      <dt>{g.label}</dt>
      <dd>
        <Roll text={g.signed ? signed(g.value, g.digits) : num(g.value, g.digits)} /> <span className="u">{g.value === null ? "" : g.unit}</span>
        {g.kind === "chosen" ? <span className="mark mark-reference">your choice</span> : <ProvenanceMark kind={g.kind} />}
        <small>{g.note}</small>
      </dd>
    </div>
  );
}

/** The 3D map with its runs. Press a run and the rain, the rivers, the lake and every number around it move together. */
export function Explorer({ input, runs, first, hero, layers, panel, title, text, children }: {
  input: RunInput; runs: RunKey[]; first: RunKey; title?: string; text?: string;
  /** Full-width opening view with the numbers laid over the map. */
  hero?: boolean;
  /** Offer height, slope and runoff potential as colours. */
  layers?: boolean;
  /** Show the curves of the lake under the map, tied to the same level. */
  panel?: boolean; children?: ReactNode;
}) {
  const { lake, now, ahead } = input;
  const [run, setRun] = useState<RunKey>(first);
  const [at, setAt] = useState(0);
  const [free, setFree] = useState<number | null>(first === "fill" ? now?.level ?? lake.marks.full : null);
  const [playing, setPlaying] = useState(false);
  const [moving, setMoving] = useState(false);
  const [basemap, setBasemap] = useState<BasemapKey>("imagery");
  const [layer, setLayer] = useState<LayerKey>("terrain");
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [flat, setFlat] = useState(false);

  useEffect(() => { setMoving(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  const steps = useMemo(() => stepsFor(run, input), [run, input]);
  const last = steps.length - 1, i = Math.min(at, last);
  const step = useMemo(() => (free !== null ? fillStep(lake, free, now) : steps[Math.max(0, i)] ?? stepsFor("now", input)[0]!), [free, lake, now, steps, i, input]);
  useEffect(() => {
    if (!playing) return;
    if (i >= last) { setPlaying(false); return; }
    const t = setTimeout(() => setAt(i + 1), STEP_MS[run]);
    return () => clearTimeout(t);
  }, [playing, i, last, run]);

  const start = (r: RunKey) => { setRun(r); setAt(0); setFree(null); setPlaying(r !== "now"); if (r !== "now") setLayer("terrain"); };
  const press = () => {
    if (playing) { setPlaying(false); return; }
    if (free !== null || i >= last) setAt(0);
    setFree(null); setPlaying(true);
  };
  const toLevel = useCallback((m: number) => { setRun("fill"); setPlaying(false); setFree(m); }, []);
  const pick = useCallback((code: string) => setOpen((p) => (p === code ? null : code)), []);

  const raining = step.mm !== null;
  const spec = LAYERS.find((l) => l.key === layer)!;
  const value = (u: MapUnit): number | null => (raining ? step.mm![u.code] ?? null : layer === "terrain" || layer === "rain" ? null : u[layer]);
  const values = map.units.map(value).filter((v) => v !== null);
  const min = Math.min(...values), max = Math.max(...values), tinted = raining || layer !== "terrain";
  const classOf = (v: number) => (raining ? rainClass(v) : layerClass(v, min, max));
  const colours = map.units.map((u) => { const v = value(u); return v === null ? "" : String(classOf(v)); }).join(" ");
  const mmKey = raining ? map.units.map((u) => step.mm![u.code] ?? "").join(" ") : null;
  const scene = useMemo(() => ({
    levelM: step.levelM, handM: step.handM, picked: open === "dam" ? null : open, moving, basemap,
    // a dry day leaves the ground as it is
    tint: tinted ? colours.split(" ").map((c) => (c === "" ? null : raining && c === "0" ? "" : RAMP[Number(c)]!)) : null,
    rainMm: mmKey === null ? null : mmKey.split(" ").map((v) => (v === "" ? null : Number(v))),
  }), [step.levelM, step.handM, open, moving, basemap, tinted, raining, colours, mmKey]);
  const pinText = (code: string) => { const v = value(map.units.find((u) => u.code === code)!); return tinted ? num(v, raining ? 0 : spec.digits) : null; };

  const label = `The Koyna catchment in 3D: ${map.units.length} sub-basins, rivers, the lake and the dam.`;
  const live = run === "now" && free === null;
  const close = () => setOpen(null);
  const popup = open === "dam" ? <DamPopup lake={lake} now={now} step={step} live={live} onClose={close} />
    : open ? <UnitPopup code={open} lake={lake} now={now} step={step} ahead={ahead} onClose={close} /> : null;
  const stamp = (
    <p className="scene-stamp">
      <strong>{step.title}</strong>{step.text}.
      {flat || failed ? " The flat map always draws the lake at its full level." : step.known ? "" : " No level for this day, so the lake is drawn as last read."}
      {!flat && !failed && step.levelM < MAPPED_FROM_M ? ` The shore below ${MAPPED_FROM_M} m is not mapped, so the lake is drawn at ${MAPPED_FROM_M} m.` : ""}
    </p>
  );
  const ramp = raining ? RAIN_CLASSES.map((c, k) => ({ k, label: `${c.label}${k > 1 ? `, ${num(c.from, 1)}+ mm` : ""}` }))
    : layer !== "terrain" ? layerEdges(min, max).map((e, k) => ({ k: k + 1, label: `${num(e, spec.digits)}+ ${spec.unit}` })) : [];
  const half = Math.ceil(step.gauges.length / 2);
  const offered = runs.filter((r) => (r !== "forecast" || ahead.length > 0) && (r !== "now" || now));
  const controls = (
    <div className="runs">
      <div className="run-pick" role="group" aria-label="Play on the map">
        {offered.map((r) => <button key={r} type="button" aria-pressed={run === r} onClick={() => start(r)}>{r === "forecast" ? `Next ${ahead.length} days` : RUN_LABEL[r]}</button>)}
      </div>
      {run === "now" ? null : (
        <div className="run-bar">
          <button type="button" className="play" onClick={press}>{playing ? "Pause" : "Play"}</button>
          <input type="range" min={0} max={last} value={i} aria-label="Step shown on the map" aria-valuetext={step.title} onChange={(e) => { setPlaying(false); setFree(null); setAt(Number(e.target.value)); }} />
        </div>
      )}
    </div>
  );
  const picture = flat || failed ? (
    <div className="flat">{stamp}<FlatMap label={label} picked={open === "dam" ? null : open} moving={moving} colour={(c) => { const v = value(map.units.find((u) => u.code === c)!); return !tinted ? "c-land" : v === null ? "c-none" : `c-${classOf(v)}`; }} onPick={pick} onHover={() => {}} />{popup}</div>
  ) : (
    <TerrainView state={scene} dam={lake.dam} label={label} inset={hero ? 285 : 0} open={open} look={run === "streams" ? "U-13" : null} pinText={pinText} basemap={basemap} onBasemap={setBasemap} onOpen={setOpen} onFail={() => setFailed(true)}>{stamp}{popup}</TerrainView>
  );
  const tiles = (from: number, to: number, side: string) => <dl className={`gauges ${side}`}>{step.gauges.slice(from, to).map((g) => <Tile key={g.key} g={g} />)}</dl>;
  if (hero) return (
    <section className={`hero${open ? " has-popup" : ""}`} id="map" aria-label="Koyna now, on the map">
      {picture}
      <div className="hero-left"><div className="hero-title">{children}</div><div className="hero-read"><LevelGauge level={step.known ? step.levelM : null} lake={lake} />{tiles(0, half, "left")}</div></div>
      {tiles(half, step.gauges.length, "right")}
      {controls}
    </section>
  );
  return (
    <>
      <section className="panel explorer" id="map" aria-labelledby="map-h">
        <h2 id="map-h">{title}</h2>
        <p className="lede">{layer !== "terrain" && !raining ? LAYER_TEXT[layer] : text}</p>
        {picture}
        {controls}
        {layers ? (
          <div className="pick" role="group" aria-label="Colour the map by">
            {STATIC_LAYERS.map((l) => <button key={l.key} type="button" aria-pressed={!raining && l.key === layer} onClick={() => { if (raining) start("now"); setLayer(l.key); }}>{l.key === "terrain" ? "No colour" : l.label}</button>)}
          </div>
        ) : null}
        {ramp.length ? <ul className="ramp">{ramp.map((c) => <li key={c.k}><i className={`c-${c.k}`} />{c.label}</li>)}</ul> : null}
        <div className={panel ? "with-instruments" : undefined}>
          {panel ? (
            <div className="instruments">
              <figure><LevelGauge level={step.known ? step.levelM : null} lake={lake} onLevel={toLevel} /><figcaption>Level, m. Drag it</figcaption></figure>
              <figure><TankGauge pct={step.gauges.find((g) => g.key === "full")?.value ?? null} /><figcaption>Live storage</figcaption></figure>
            </div>
          ) : null}
          <dl className="gauges flow">{step.gauges.map((g) => <Tile key={g.key} g={g} />)}</dl>
        </div>
        <p className="player-row">
          <label className="toggle"><input type="checkbox" checked={moving} onChange={(e) => setMoving(e.target.checked)} /> Animate rain and rivers</label>
          <label className="toggle"><input type="checkbox" checked={flat || failed} disabled={failed} onChange={(e) => setFlat(e.target.checked)} /> Flat map</label>
          {failed ? "This browser cannot draw the 3D map, so here is the flat one." : ""}
        </p>
        {children}
      </section>
      {panel ? <LakePanel lake={lake} level={free ?? step.levelM} reading={now ? { day: now.day, m: now.level } : null} onLevel={toLevel} /> : null}
    </>
  );
}
