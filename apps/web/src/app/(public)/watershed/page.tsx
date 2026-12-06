import type { Metadata } from "next";
import { FigureCaption } from "@/components/data/FigureCaption";
import { MapPanel } from "@/components/map/MapPanel";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { loadGisSummary } from "@/lib/data/gis";
import { num } from "@/lib/format";

export const metadata: Metadata = {
  title: "Watershed",
  description: "Drainage basins, streams and catchment area of the Shivsagar reservoir.",
};

export default function WatershedPage() {
  const gis = loadGisSummary();
  const total = gis?.basins.reduce((s, b) => s + b.areaKm2, 0) ?? 0;

  return (
    <div className="shell py-8">
      <p className="text-[11px] tracking-[0.1em] text-ink-3 uppercase">Watershed</p>
      <h1 className="mt-1 text-[2rem] sm:text-[2.4rem]">Where the water comes from</h1>
      <p className="mt-2 max-w-[62ch] text-[14px] leading-6 text-ink-2">
        The Shivsagar catchment drains the western flank of the Western Ghats. The GIS delineation resolves{" "}
        {gis ? `${gis.basins.length} basins` : "the basins"} and {gis?.streamCount ?? "several hundred"} streams; the
        hydrological model will run on 19 units.
      </p>

      <Banner variant="info" className="mt-6" title="Saturation and runoff are not available yet">
        Both columns require the semi-distributed 19-unit model, which is not built. The lumped model is calibrated, but
        it has one soil store for the whole catchment — showing a per-basin saturation from it would be an invention.
      </Banner>

      <div className="mt-6 grid gap-4 lg:grid-cols-12">
        <Card
          className="lg:col-span-8"
          title="Catchment"
          subtitle={gis ? `${num(gis.catchmentKm2 ?? total, 0)} km² · basins, streams and catchment boundary` : "Geometry not available"}
        >
          <MapPanel />
          <FigureCaption>
            Click a basin marker for its area and share. Geometry: GIS delineation, 2026. Basemap © OpenStreetMap
            contributors, © CARTO.
          </FigureCaption>
        </Card>

        <Card className="lg:col-span-4" title="Basins" subtitle="GIS delineation">
          {gis ? (
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] tracking-wide text-ink-3 uppercase">
                  <th className="py-2 font-medium">Basin</th>
                  <th className="py-2 text-right font-medium">km²</th>
                  <th className="py-2 text-right font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {gis.basins.map((b) => (
                  <tr key={b.basinId} className="border-b border-line/60 last:border-0">
                    <td className="py-2">{b.name}</td>
                    <td className="tnum py-2 text-right font-mono">{num(b.areaKm2, 1)}</td>
                    <td className="tnum py-2 text-right font-mono">{num((b.areaKm2 / total) * 100, 1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[13px] text-ink-2">Basin geometry is not available on this deployment.</p>
          )}
          <div className="mt-4 space-y-3 border-t border-line pt-3 text-[12px] leading-5 text-ink-2">
            <p>
              <span className="font-medium text-ink">3 basins, 19 model units.</span> The delineation above is
              topographic (3 large basins). The model plan splits the catchment into 19 response units for calibration
              and reporting. They are different objects and are never drawn as if they were the same map.
            </p>
            <p>
              <span className="font-medium text-ink">Saturation</span> will be the GR4J soil store as a fraction of its
              capacity, <span className="font-mono">S / x1</span>. <span className="font-medium text-ink">Runoff</span>{" "}
              will be the generated flow per unit.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
