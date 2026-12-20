import { DataTable, LoadError, PageTitle, RunStatus } from "@/components/admin/parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { FAILED_HEADING, FORECAST_SCHEDULE, RECENT_FAILURES, WEEK_HEADING } from "@/lib/admin/copy";
import type { Cycle, Run } from "@/lib/admin/types";
import { formatIst, MISSING } from "@/lib/format";
import Link from "next/link";

export default async function ControlRoom() {
  const cycles = await adminGet<Cycle[]>("/cycles");
  const failures = await adminGet<Run[]>("/runs?status=failed");
  if (cycles.state === "error") return <LoadError error={cycles.error} />;
  return (
    <>
      <PageTitle title="Control room" asOf={cycles.meta.generated_at}>{FORECAST_SCHEDULE}</PageTitle>
      <Card title="Cycle state" padded={false}>
        <DataTable
          empty="No ingest or forecast run has been recorded yet."
          columns={[{ head: "Process" }, { head: "State" }, { head: "Last run" }, { head: "Last good run" },
            { head: WEEK_HEADING, right: true }, { head: FAILED_HEADING, right: true }, { head: "Last error" }]}
          rows={cycles.data.map((c) => ({
            key: `${c.kind}-${c.name}`,
            cells: [
              <span key="n"><span className="font-medium">{c.kind === "ingest" ? "Ingest" : "Forecast"}</span> {c.name}</span>,
              <span key="s" className="flex flex-wrap gap-1">
                <RunStatus status={c.last_status} stuck={c.stuck} />
                {c.overdue ? <Badge variant="destructive">overdue</Badge> : null}
              </span>,
              formatIst(c.last_at), c.last_ok_at ? formatIst(c.last_ok_at) : "Never", c.runs_7d, c.failed_7d, c.last_error ?? MISSING,
            ],
          }))}
        />
      </Card>
      <Card
        title="Latest failures" padded={false}
        actions={<Link className="text-sm text-primary hover:underline" href="/admin/runs?status=failed">All failed runs</Link>}
      >
        {failures.state === "error" ? <p className="p-5 text-sm text-destructive">{failures.error}</p> : (
          <DataTable
            empty="No failed runs."
            columns={[{ head: "Time" }, { head: "Process" }, { head: "Error" }]}
            rows={failures.data.slice(0, RECENT_FAILURES).map((r) => ({
              key: `${r.kind}-${r.id}`, cells: [formatIst(r.at), `${r.kind} ${r.name}`, r.error ?? "No error text recorded"],
            }))}
          />
        )}
      </Card>
    </>
  );
}
