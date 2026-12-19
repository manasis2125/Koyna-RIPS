"use client";

import "leaflet/dist/leaflet.css";
import type { Feature, FeatureCollection, Geometry, Position } from "geojson";
import type { PathOptions } from "leaflet";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, GeoJSON, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";
import { num } from "@/lib/format";
import { SITE } from "@/lib/site";

interface BasinProps {
  name: string;
  basinid: number;
  area_km2: number;
}

interface UnitProps {
  uid: number;
  code: string;
  area_km2: number;
  elev_mean_m: number;
  slope_mean_deg: number;
  tc_kirpich_h: number;
  submerged_frl_km2: number;
  drains_to_code: string;
}

type Basins = FeatureCollection<Geometry, BasinProps>;
type Units = FeatureCollection<Geometry, UnitProps>;
type Streams = FeatureCollection<Geometry, { order: number; length_km: number }>;

const LIGHT = { ink: "#11161c", brand: "#184e6f", unit: "#0f766e", stream: "#3b4f99", streamOpacity: 0.6 };
const DARK = { ink: "#eaece8", brand: "#6cb4de", unit: "#3bb6ab", stream: "#889ce8", streamOpacity: 0.72 };

function useIsDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () =>
      setDark(
        document.documentElement.dataset.theme === "dark" ||
          (!document.documentElement.dataset.theme && window.matchMedia("(prefers-color-scheme: dark)").matches),
      );
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

function positions(geometry: Geometry): Position[] {
  switch (geometry.type) {
    case "Polygon":
      return geometry.coordinates.flat();
    case "MultiPolygon":
      return geometry.coordinates.flat(2);
    default:
      return [];
  }
}

function FitCatchment({ data }: { data: FeatureCollection | null }) {
  const map = useMap();
  useEffect(() => {
    if (!data) return;
    const coords = data.features.flatMap((f) => positions(f.geometry));
    if (coords.length === 0) return;
    const lats = coords.map((c) => c[1]!);
    const lons = coords.map((c) => c[0]!);
    map.fitBounds(
      [
        [Math.min(...lats), Math.min(...lons)],
        [Math.max(...lats), Math.max(...lons)],
      ],
      { padding: [16, 16] },
    );
  }, [data, map]);
  return null;
}

function centroid<T>(feature: Feature<Geometry, T>): [number, number] {
  const ring =
    feature.geometry.type === "Polygon"
      ? feature.geometry.coordinates[0]
      : feature.geometry.type === "MultiPolygon"
        ? feature.geometry.coordinates[0]?.[0]
        : undefined;
  if (!ring || ring.length === 0) return [73.7, 17.4];
  const sum = ring.reduce<[number, number]>((acc, c) => [acc[0] + c[0]!, acc[1] + c[1]!], [0, 0]);
  return [sum[0] / ring.length, sum[1] / ring.length];
}

export default function CatchmentMap({
  defaultLayer = "units",
  highlightedCodes,
}: {
  defaultLayer?: "units" | "basins";
  highlightedCodes?: string[];
}) {
  const dark = useIsDark();
  const palette = dark ? DARK : LIGHT;
  const [layer, setLayer] = useState<"units" | "basins">(defaultLayer);
  const [basins, setBasins] = useState<Basins | null>(null);
  const [units, setUnits] = useState<Units | null>(null);
  const [streams, setStreams] = useState<Streams | null>(null);
  const [catchment, setCatchment] = useState<Basins | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async <T,>(file: string): Promise<T | null> => {
      try {
        const r = await fetch(`${SITE.gisBaseUrl}/${file}`);
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as T;
      } catch {
        return null;
      }
    };
    Promise.all([
      load<Units>("koyna_units_v2.geojson"),
      load<Basins>("koyna_subbasins.geojson"),
      load<Streams>("koyna_streams.geojson"),
      load<Basins>("koyna_catchment.geojson"),
    ]).then(([u, b, s, c]) => {
      if (cancelled) return;
      setUnits(u);
      setBasins(b);
      setStreams(s);
      setCatchment(c);
      setFailed(!u && !b && !c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalArea = useMemo(() => basins?.features.reduce((s, f) => s + f.properties.area_km2, 0) ?? 0, [basins]);
  const highlighted = useMemo(() => new Set(highlightedCodes ?? []), [highlightedCodes]);

  const basinStyle = (): PathOptions => ({
    color: palette.brand,
    weight: 1.4,
    fillColor: palette.brand,
    fillOpacity: 0.08,
  });

  return (
    <div className="relative overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLayer("units")}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${layer === "units" ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent"}`}
          >
            19 Sub-Watersheds ({units?.features.length ?? 19})
          </button>
          <button
            type="button"
            onClick={() => setLayer("basins")}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${layer === "basins" ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-accent"}`}
          >
            3 Drainage Basins ({basins?.features.length ?? 3})
          </button>
        </div>
        <span className="hidden text-[11px] text-muted-foreground sm:inline">Click any marker for details</span>
      </div>

      <MapContainer center={[17.45, 73.74]} zoom={10} scrollWheelZoom={false} className="h-[420px] w-full">
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxZoom={18}
        />
        <FitCatchment data={catchment ?? basins ?? units} />

        {catchment ? (
          <GeoJSON data={catchment} style={{ color: palette.ink, weight: 1.5, fill: false, dashArray: "5 4", opacity: 0.7 }} />
        ) : null}

        {streams ? (
          <GeoJSON
            data={streams}
            style={(feature) => ({
              color: palette.stream,
              weight: 0.5 + ((feature?.properties as { order?: number } | undefined)?.order ?? 1) * 0.3,
              opacity: palette.streamOpacity,
              fill: false,
            })}
          />
        ) : null}

        {layer === "basins" && basins ? <GeoJSON data={basins} style={basinStyle} /> : null}
        {layer === "units" && units ? (
          <GeoJSON
            key={`units-${highlightedCodes?.join(",") ?? "all"}`}
            data={units}
            style={(feature) => {
              const code = (feature?.properties as UnitProps | undefined)?.code ?? "";
              const isMatch = highlighted.size === 0 || highlighted.has(code);
              return {
                color: palette.unit,
                weight: isMatch ? 1.4 : 0.7,
                fillColor: palette.unit,
                fillOpacity: isMatch ? 0.16 : 0.03,
                opacity: isMatch ? 0.9 : 0.35,
              };
            }}
          />
        ) : null}

        {layer === "units" &&
          units?.features.map((f) => {
            const [lon, lat] = centroid(f);
            const p = f.properties;
            const isMatch = highlighted.size === 0 || highlighted.has(p.code);
            return (
              <CircleMarker
                key={p.code}
                center={[lat, lon]}
                radius={isMatch ? 4 : 2.5}
                pathOptions={{
                  color: palette.unit,
                  fillColor: palette.unit,
                  fillOpacity: isMatch ? 1 : 0.35,
                  weight: 1,
                }}
              >
                <Popup>
                  <div className="min-w-[205px] font-sans text-[12px] leading-5">
                    <div className="font-mono text-[13px] font-semibold text-ink">
                      {p.code} <span className="text-[11px] font-normal text-ink-3">→ {p.drains_to_code}</span>
                    </div>
                    <dl className="mt-1 space-y-0.5 font-mono text-[11px]">
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">Area</dt>
                        <dd className="tnum">{num(p.area_km2, 2)} km²</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">Mean elev / slope</dt>
                        <dd className="tnum">
                          {num(p.elev_mean_m, 0)} m · {num(p.slope_mean_deg, 1)}°
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">FRL submerged</dt>
                        <dd className="tnum">{num(p.submerged_frl_km2, 2)} km²</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">Kirpich Tc</dt>
                        <dd className="tnum">{num(p.tc_kirpich_h, 2)} h</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">S/x1 · Runoff</dt>
                        <dd className="text-ink-3">pending 19-unit</dd>
                      </div>
                    </dl>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}

        {layer === "basins" &&
          basins?.features.map((f) => {
            const [lon, lat] = centroid(f);
            return (
              <CircleMarker
                key={f.properties.basinid}
                center={[lat, lon]}
                radius={4}
                pathOptions={{ color: palette.brand, fillColor: palette.brand, fillOpacity: 1, weight: 1 }}
              >
                <Popup>
                  <div className="min-w-[190px] font-sans text-[12px] leading-5">
                    <div className="text-[13px] font-semibold text-ink">{f.properties.name}</div>
                    <div className="mb-1 font-mono text-[11px] text-ink-3">Basin id {f.properties.basinid}</div>
                    <dl className="space-y-0.5 font-mono text-[11px]">
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">Area</dt>
                        <dd className="tnum">{num(f.properties.area_km2, 1)} km²</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-3">Share</dt>
                        <dd className="tnum">{num((f.properties.area_km2 / totalArea) * 100, 1)}%</dd>
                      </div>
                    </dl>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}
      </MapContainer>

      {failed ? (
        <div className="absolute inset-x-3 top-12 border border-warn bg-surface/95 px-3 py-2 text-[12px] text-ink">
          Map geometry is not available at <span className="font-mono">{SITE.gisBaseUrl}</span>. The unit table carries the same figures.
        </div>
      ) : null}

      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border bg-card/95 px-2.5 py-1.5 text-[11px] leading-4 text-foreground shadow-xs">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2 w-3 border" style={{ borderColor: layer === "units" ? palette.unit : palette.brand }} />
          <span>{layer === "units" ? "19 model units (v2)" : "3 topographic basins"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-0.5 w-3" style={{ backgroundColor: palette.stream }} />
          <span>Streams</span>
        </div>
      </div>
    </div>
  );
}
