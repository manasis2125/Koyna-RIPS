import { DataTable, LoadError, PageTitle, Panel } from "@/components/admin/parts";
import { adminGet } from "@/lib/admin/api";
import type { ParameterGroup } from "@/lib/admin/types";

export default async function ParametersPage() {
  const r = await adminGet<ParameterGroup[]>("/parameters");
  if (r.state === "error") return <LoadError error={r.error} />;
  return (
    <>
      <PageTitle title="Parameters">
        The settings the live system runs on, with the file each comes from. They are read only here: a change goes through the code, its tests and a decision log entry.
      </PageTitle>
      {r.data.map((g) => (
        <Panel key={g.name} title={g.name} right={g.parameters.length}>
          <DataTable empty="None." columns={[{ head: "Name" }, { head: "Value", right: true }, { head: "Unit" }, { head: "Meaning" }, { head: "File" }]}
            rows={g.parameters.map((p) => ({ key: p.name, cells: [p.name, <b key="v">{p.value}</b>, p.unit, p.meaning, <code key="s" className="break-all text-xs text-muted-foreground">{p.source}</code>] }))} />
        </Panel>
      ))}
    </>
  );
}
