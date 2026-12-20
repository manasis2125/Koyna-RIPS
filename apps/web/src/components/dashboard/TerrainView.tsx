// no-literals: 3D view controls
"use client";

import map from "@/data/map.json";
import { BASEMAPS, type BasemapKey } from "@/lib/basemap";
import type { DamShape, Scene3D, SceneState, ViewName } from "@/lib/scene3d";
import { useEffect, useRef, useState, type ReactNode } from "react";

const VIEWS: { key: ViewName; label: string }[] = [{ key: "all", label: "Catchment" }, { key: "dam", label: "Dam" }, { key: "top", label: "From above" }];

/** Wraps the three.js scene. It loads only when the panel comes near the screen; `onFail` hands over to the flat map. */
export function TerrainView({ state, dam, label, inset, open, look, pinText, basemap, onBasemap, onOpen, onFail, children }: {
  state: SceneState; dam: DamShape; label: string; inset: number; open: string | null; /** Sub-basin to look at while nothing is open. */ look: string | null; pinText: (code: string) => string | null;
  basemap: BasemapKey; onBasemap: (b: BasemapKey) => void; onOpen: (key: string | null) => void; onFail: () => void; children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null), labels = useRef(new Map<string, HTMLElement>());
  const scene = useRef<Scene3D | null>(null), latest = useRef(state), pick = useRef(onOpen), fail = useRef(onFail);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<ViewName>("all");
  latest.current = state; pick.current = onOpen; fail.current = onFail;

  useEffect(() => {
    const el = host.current!;
    let gone = false;
    const start = async () => {
      try {
        const m = await import("@/lib/scene3d");
        const files = await m.loadScene();
        if (gone) return;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        scene.current = m.createScene(el, files, dam, labels.current, { still, inset, onPick: (c) => pick.current(c) });
        scene.current.set(latest.current);
        setReady(true);
      } catch (e) {
        console.warn("3D map not available:", e);
        if (!gone) fail.current();
      }
    };
    const near = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { near.disconnect(); void start(); } }, { rootMargin: "600px" });
    near.observe(el);
    const theme = new MutationObserver(() => scene.current?.set(latest.current));
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => { gone = true; near.disconnect(); theme.disconnect(); scene.current?.dispose(); scene.current = null; };
  }, [dam, inset]);
  useEffect(() => { scene.current?.set(state); }, [state]);

  const go = (v: ViewName, unit?: string) => { setView(v); scene.current?.view(v, unit); };
  // opening a popup takes the camera there; closing it brings the whole catchment back
  const aim = open ?? look, was = useRef(aim);
  useEffect(() => {
    if (was.current === aim) return;
    was.current = aim;
    if (aim === "dam") go("dam"); else if (aim) go("unit", aim); else go("all");
  }, [aim]);
  const ref = (key: string) => (el: HTMLElement | null) => { if (el) labels.current.set(key, el); else labels.current.delete(key); };
  return (
    <div className={`scene${ready ? " ready" : ""} view-${view}`}>
      <div ref={host} className="scene-canvas" role="img" aria-label={label} />
      <div className="scene-labels">
        {map.units.map((u) => {
          const v = pinText(u.code);
          return <div key={u.code} ref={ref(u.code)} className="pin pin-unit"><button type="button" aria-pressed={open === u.code} onClick={() => onOpen(open === u.code ? null : u.code)}>{u.name}{v === null ? null : <b> {v}</b>}</button></div>;
        })}
        <div ref={ref("dam")} className="pin pin-dam"><button type="button" aria-pressed={open === "dam"} onClick={() => onOpen(open === "dam" ? null : "dam")}>Koyna Dam<span>level staff and rain gauge</span></button></div>
      </div>
      {ready ? null : <p className="scene-wait" role="status">Loading the 3D map</p>}
      <div className="scene-views">
        <div role="group" aria-label="View">
          {VIEWS.map((v) => <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => go(v.key)}>{v.label}</button>)}
        </div>
        <label><span className="sr-only">Map under the terrain</span>
          <select value={basemap} onChange={(e) => onBasemap(e.target.value as BasemapKey)}>{BASEMAPS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select>
        </label>
      </div>
      <div className="scene-tools" role="group" aria-label="Turn and zoom">
        <button type="button" aria-label="Zoom in" onClick={() => scene.current?.zoom(1)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => scene.current?.zoom(-1)}>−</button>
        <button type="button" aria-label="Turn left" onClick={() => scene.current?.turn(-1)}>↺</button>
        <button type="button" aria-label="Turn right" onClick={() => scene.current?.turn(1)}>↻</button>
      </div>
      <p className="scene-credit">{BASEMAPS.find((b) => b.key === basemap)!.credit}</p>
      {children}
    </div>
  );
}
