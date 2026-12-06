"use client";

import dynamic from "next/dynamic";

/**
 * Leaflet is client-only and below the fold, so it is split out of the dashboard bundle entirely.
 * `ssr: false` is required: Leaflet touches `window` at import time.
 */
const CatchmentMap = dynamic(() => import("./CatchmentMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] items-center justify-center rounded-[4px] border border-line bg-surface-2">
      <span className="text-[12px] text-ink-3">Loading map…</span>
    </div>
  ),
});

export function MapPanel() {
  return <CatchmentMap />;
}
