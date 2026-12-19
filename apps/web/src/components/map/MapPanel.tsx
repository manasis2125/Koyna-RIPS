"use client";

import dynamic from "next/dynamic";

const CatchmentMap = dynamic(() => import("./CatchmentMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] items-center justify-center border border-line bg-surface-2">
      <span className="font-mono text-[11.5px] text-ink-3">LOADING GIS GEOMETRY…</span>
    </div>
  ),
});

export function MapPanel({
  defaultLayer = "units",
  highlightedCodes,
}: {
  defaultLayer?: "units" | "basins";
  highlightedCodes?: string[];
}) {
  return <CatchmentMap defaultLayer={defaultLayer} highlightedCodes={highlightedCodes} />;
}
