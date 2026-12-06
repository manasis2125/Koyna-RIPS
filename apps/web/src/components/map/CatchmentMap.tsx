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

type Basins = FeatureCollection<Geometry, BasinProps>;
type Streams = FeatureCollection<Geometry, { order: number; length_km: number }>;

/**
 * Leaflet paints SVG attributes, where `var(--token)` is unreliable, so the palette is resolved in JS.
 * Two sets: the light tokens look wrong on dark CARTO tiles (a #1d4e63 basin at 6 % fill disappears),
 * and the map must follow the theme toggle like every other figure on the page.
 */
const PALETTE = {
  light: { ink: "#2b3a44", brand: "#1d4e63", stream: "#3f7d96", basinFill: 0.06, streamOpacity: 0.65 },
  dark: { ink: "#c3ced6", brand: "#8fc3da", stream: "#6aa8c0", basinFill: 0.1, streamOpacity: 0.7 },
} as const;

type Palette = (typeof PALETTE)[keyof typeof PALETTE];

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

function FitCatchment({ data }: { data: Basins | null }) {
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
      { padding: [18, 18] },
    );
  }, [data, map]);
  return null;
}

/** Rough centroid of the outer ring; good enough for a label marker. */
function centroid(feature: Feature<Geometry, BasinProps>): [number, number] {
  const ring = feature.geometry.type === "Polygon" ? feature.geometry.coordinates[0] : feature.geometry.type === "MultiPolygon" ? feature.geometry.coordinates[0]?.[0] : undefined;
  if (!ring || ring.length === 0) return [73.7, 17.4];
  const sum = ring.reduce<[number, number]>((acc, c) => [acc[0] + c[0]!, acc[1] + c[1]!], [0, 0]);
  return [sum[0] / ring.length, sum[1] / ring.length];
}

export default function CatchmentMap() {
  const dark = useIsDark();
  const [basins, setBasins] = useState<Basins | null>(null);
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
      load<Basins>("koyna_subbasins.geojson"),
      load<Streams>("koyna_streams.geojson"),
      load<Basins>("koyna_catchment.geojson"),
    ]).then(([b, s, c]) => {
      if (cancelled) return;
      setBasins(b);
      setStreams(s);
      setCatchment(c);
      setFailed(!b && !c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const totalArea = useMemo(() => basins?.features.reduce((s, f) => s + f.properties.area_km2, 0) ?? 0, [basins]);
  const palette: Palette = dark ? PALETTE.dark : PALETTE.light;

  const basinStyle = (): PathOptions => ({
    color: palette.brand,
    weight: 1.25,
    fillColor: palette.brand,
    fillOpacity: palette.basinFill,
  });

  return (
    <div className="relative overflow-hidden rounded-[4px] border border-line">
      <MapContainer center={[17.4, 73.7]} zoom={10} scrollWheelZoom={false} className="h-[420px] w-full">
        <TileLayer
          key={dark ? "dark" : "light"}
          url={
            dark
              ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              : "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          }
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
          maxZoom={18}
        />
        <FitCatchment data={basins ?? catchment} />

        {catchment ? (
          <GeoJSON
            data={catchment}
            style={{ color: palette.ink, weight: 1.5, fill: false, dashArray: "5 4", opacity: 0.7 }}
          />
        ) : null}

        {streams ? (
          <GeoJSON
            data={streams}
            style={(feature) => ({
              color: palette.stream,
              weight: 0.5 + ((feature?.properties as { order?: number } | undefined)?.order ?? 1) * 0.35,
              opacity: palette.streamOpacity,
              fill: false,
            })}
          />
        ) : null}

        {basins ? <GeoJSON data={basins} style={basinStyle} /> : null}

        {basins?.features.map((f) => {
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
                  <div className="mb-1 font-mono text-[11px] text-ink-3">Delineation id {f.properties.basinid}</div>
                  <dl className="space-y-0.5">
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-3">Area</dt>
                      <dd className="tnum font-mono">{num(f.properties.area_km2, 1)} km²</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-3">Share</dt>
                      <dd className="tnum font-mono">{num((f.properties.area_km2 / totalArea) * 100, 1)}%</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-3">Saturation</dt>
                      <dd className="text-ink-3">not available</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-3">Runoff</dt>
                      <dd className="text-ink-3">not available</dd>
                    </div>
                  </dl>
                  <p className="mt-1.5 border-t border-line pt-1 text-[10.5px] text-ink-3">
                    Geometry: GIS delineation, 2026. Saturation needs the semi-distributed model.
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {failed ? (
        <div className="absolute inset-x-3 top-3 rounded-[4px] border border-warn/50 bg-surface/95 px-3 py-2 text-[12px] text-ink">
          Map geometry is not available at <span className="font-mono">{SITE.gisBaseUrl}</span>. The basin table below
          carries the same information.
        </div>
      ) : null}

      <div className="pointer-events-none absolute bottom-3 left-3 rounded-[4px] border border-line bg-surface/95 px-2.5 py-2 text-[10.5px] leading-4 text-ink-2 shadow-sm">
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2.5 w-2.5 rounded-[1px]"
            style={{ border: `1px solid ${palette.brand}`, backgroundColor: `${palette.brand}1a` }}
          />{" "}
          Basin
        </div>
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="h-[2px] w-3" style={{ backgroundColor: palette.stream }} /> Stream
        </div>
        <div className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2.5 w-2.5 rounded-[1px] border border-dashed"
            style={{ borderColor: palette.ink }}
          />{" "}
          Catchment
        </div>
      </div>
    </div>
  );
}
