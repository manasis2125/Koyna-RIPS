import { DataTable, LoadError, PageTitle, RunStatus } from "@/components/admin/parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { duration, jsonText, SELECT_CLASS as SELECT } from "@/lib/admin/copy";
import { one, pageNumber } from "@/lib/admin/query";
import type { Run } from "@/lib/admin/types";
import { formatIst, MISSING } from "@/lib/format";
import Link from "next/link";

function detail(r: Run): string {
  if (r.error) return r.error;
  if (r.kind === "ingest") return r.counts ? Object.entries(r.counts).map(([k, v]) => `${k} ${jsonText(v)}`).join(", ") : MISSING;
  return [r.version, ...(r.flags ?? [])].filter(Boolean).join(", ");
}

export default async function RunsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const filter = new URLSearchParams();
  for (const k of ["kind", "status"]) if (one(q[k])) filter.set(k, one(q[k]));
  const page = pageNumber(q.page);
  const link = (p: number) => {
    const s = new URLSearchParams(filter);
    s.set("page", String(p));
    return `/runs?${s}`;
  };
  const runs = await adminGet<Run[]>(link(page));
  if (runs.state === "error") return <LoadError error={runs.error} />;
  return (
    <>
      <PageTitle title="Runs" asOf={runs.meta.generated_at}>
        Every ingest and forecast run on record, newest first. Open a forecast run to see its numbers.
      </PageTitle>
      <form className="flex flex-wrap items-end gap-3" action="/admin/runs">
        <label className="text-sm">Process
          <select name="kind" defaultValue={filter.get("kind") ?? ""} className={SELECT}>
            <option value="">All</option><option value="ingest">Ingest</option><option value="forecast">Forecast</option>
          </select>
        </label>
        <label className="text-sm">State
          <select name="status" defaultValue={filter.get("status") ?? ""} className={SELECT}>
            <option value="">All</option><option value="ok">ok</option><option value="failed">failed</option><option value="running">running</option>
          </select>
        </label>
        <Button type="submit" variant="outline">Filter</Button>
      </form>
      <Card className="rounded-2xl" padded={false}>
        <DataTable
          empty="No runs match."
          columns={[{ head: "Time" }, { head: "Process" }, { head: "State" }, { head: "Took", right: true }, { head: "Details" }]}
          rows={runs.data.map((r) => ({
            key: `${r.kind}-${r.id}`,
            cells: [
              formatIst(r.at),
              r.kind === "forecast"
                ? <Link key="l" className="text-primary hover:underline" href={`/admin/runs/${r.id}`}>Forecast {r.name}</Link>
                : `Ingest ${r.name}`,
              <RunStatus key="s" status={r.status} stuck={r.stuck} />, duration(r.started_at, r.finished_at), detail(r),
            ],
          }))}
        />
      </Card>
      <div className="flex gap-3 text-sm">
        {page > 1 ? <Link className="text-primary hover:underline" href={`/admin${link(page - 1)}`}>Newer runs</Link> : null}
        {runs.meta.has_more ? <Link className="text-primary hover:underline" href={`/admin${link(page + 1)}`}>Older runs</Link> : null}
      </div>
    </>
  );
}
