import { OverviewClient } from "@/components/data/OverviewClient";
import { EmptyState } from "@/components/ui/EmptyState";
import { Unavailable } from "@/components/Unavailable";
import type { ApiResult, DailyRow } from "@/lib/api";
import { levelFreshness } from "@/lib/freshness";
import { damGeometry, getCurve, getHydraulicsParams, getOfficialEac, getReference } from "@/lib/koyna";
import { buildOverview, type WindowKey } from "@/lib/overview";

/** The overview page as a pure function of the API result. */
export function OverviewView({ daily, window, now }: { daily: ApiResult<DailyRow[]>; window: WindowKey; now: Date }) {
  const heading = <h1 className="text-2xl font-semibold">Koyna Dam, Shivsagar Reservoir</h1>;
  if (!daily.ok) return <div className="space-y-4">{heading}<Unavailable error={daily.error} /></div>;
  const reference = getReference(), curve = getCurve(), eac = getOfficialEac(), hydraulics = getHydraulicsParams();
  if (!reference || !curve || !eac || !hydraulics) {
    return <div className="space-y-4">{heading}<Unavailable error="Dam reference files are missing on the server" /></div>;
  }
  const { latest, points, removedLevels } = buildOverview(daily.data, reference, curve, eac);
  if (!latest) return <div className="space-y-4">{heading}<EmptyState title="No reservoir data yet" /></div>;
  return (
    <OverviewClient
      latest={latest}
      points={points}
      removedLevels={removedLevels}
      freshness={levelFreshness(latest.day, now)}
      dam={damGeometry(reference, hydraulics)}
      note={daily.meta.note}
      methodVersion={daily.meta.method_version}
      initialWindow={window}
    />
  );
}
