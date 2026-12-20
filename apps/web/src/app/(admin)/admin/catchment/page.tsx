import { DataTable, LoadError, PageTitle, Panel } from "@/components/admin/parts";
import { RiversView } from "@/components/dashboard/Dashboard";
import map from "@/data/map.json";
import { adminGet } from "@/lib/admin/api";
import { num } from "@/lib/format";
import { loadSite } from "@/lib/load";

export default async function CatchmentPage() {
  const me = await adminGet<{ email: string }>("/me");
  if (me.state === "error") return <LoadError error={me.error} />;
  return (
    <>
      <PageTitle title="Catchment">The public site’s 3D map. Tap a sub-basin or the dam for its readings.</PageTitle>
      <RiversView {...await loadSite()} />
      <Panel title="All sub-basins" right={map.units.length} sub="Runoff per sub-basin does not exist: the model treats the catchment as one unit. The only public rain gauge is at the dam.">
        <DataTable empty="None." columns={[{ head: "Code" }, { head: "Name" }, { head: "Area, km²", right: true }, { head: "Mean height, m", right: true }, { head: "Slope, °", right: true }, { head: "Curve number", right: true }, { head: "Under the full lake, km²", right: true }]}
          rows={map.units.map((u) => ({ key: u.code, cells: [<code key="c">{u.code}</code>, u.name, num(u.areaKm2, 1), num(u.elevM), num(u.slopeDeg, 1), num(u.cn, 1), num(u.lakeKm2, 1)] }))} />
      </Panel>
    </>
  );
}
