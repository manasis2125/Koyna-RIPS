import { DataTable, LoadError, PageTitle } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { FORECAST_SCHEDULE, OFFICIAL_RULE, PROJECT_LIMITS, PROJECT_PEOPLE, PROJECT_ROWS } from "@/lib/admin/copy";
import { SITE } from "@/lib/site";

export default async function ProjectPage() {
  // This page has no data of its own, but it is still admin only.
  const me = await adminGet<{ email: string }>("/me");
  if (me.state === "error") return <LoadError error={me.error} />;
  return (
    <>
      <PageTitle title="Project">{SITE.description}</PageTitle>
      <Card className="rounded-2xl" title="People" subtitle={OFFICIAL_RULE} padded={false}>
        <DataTable empty="" columns={[{ head: "Name" }, { head: "Role" }]} rows={PROJECT_PEOPLE.map((x) => ({ key: x.name, cells: [x.name, x.role] }))} />
      </Card>
      <Card className="rounded-2xl" title="What feeds the site" subtitle={FORECAST_SCHEDULE} padded={false}>
        <DataTable
          empty="Nothing listed."
          columns={[{ head: "Part" }, { head: "Method" }, { head: "Label" }]}
          rows={PROJECT_ROWS.map((p) => ({ key: p.name, cells: [p.name, p.value, <Badge key="l" variant={p.label}>{p.label}</Badge>] }))}
        />
      </Card>
      <Card className="rounded-2xl" title="Known limits">
        <ul className="list-disc space-y-1 pl-5 text-sm">{PROJECT_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
      </Card>
      <p className="text-sm"><a className="text-primary hover:underline" href={SITE.repoUrl}>Source code and decision log</a></p>
    </>
  );
}
