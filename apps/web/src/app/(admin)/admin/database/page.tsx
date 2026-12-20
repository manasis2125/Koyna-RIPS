import { NeedleDial, RingDial } from "@/components/admin/dials";
import { DataTable, LoadError, PageTitle, StatDial } from "@/components/admin/parts";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { BACKUP_TEXT, bytes, seconds } from "@/lib/admin/copy";
import { LIMITS, limitTone, pct } from "@/lib/admin/tone";
import type { Database } from "@/lib/admin/types";
import { formatIst, MISSING, num } from "@/lib/format";

export default async function DatabasePage() {
  const r = await adminGet<Database>("/database");
  if (r.state === "error") return <LoadError error={r.error} />;
  const { info, tables, activity } = r.data;
  return (
    <>
      <PageTitle title="Database" asOf={r.meta.generated_at}>
        {info
          ? `Postgres ${info.version}, ${bytes(info.size_bytes)} in all, schema revision ${info.schema_revision ?? "unknown"}, up since ${formatIst(info.started_at)}. `
          : null}
        Neon stops an idle database and starts it on demand, so a recent start is normal.
      </PageTitle>
      {info ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatDial label="Connections" value={num(info.connections)} sub={`of ${num(info.max_connections)}`}><NeedleDial value={pct(info.connections, info.max_connections)} {...LIMITS.connectionPct} label="Share of connections in use" /></StatDial>
          <StatDial label="Reads from memory" value={info.cache_hit_pct === null ? MISSING : `${num(info.cache_hit_pct, 1)}%`} sub="Since the counters began"><RingDial value={info.cache_hit_pct} max={LIMITS.connectionPct.max} text="" label="Reads from memory" tone={limitTone(info.cache_hit_pct, LIMITS.cachePct.warn, LIMITS.cachePct.bad, "high")} /></StatDial>
          <StatDial label="Rolled back" value={num(info.rollbacks)} sub={`${num(info.commits)} committed, ${num(info.deadlocks)} deadlocks`}><NeedleDial value={pct(info.rollbacks, info.commits + info.rollbacks)} {...LIMITS.errorPct} label="Share of transactions rolled back" /></StatDial>
        </div>
      ) : null}
      <Card className="rounded-2xl"
        title="Tables" padded={false}
        subtitle="Row counts are the database's own estimate. A dash means it has not counted yet, or the table records no write time."
      >
        <DataTable
          empty="No tables."
          columns={[{ head: "Table" }, { head: "Size", right: true }, { head: "Rows, estimate", right: true }, { head: "Dead rows", right: true }, { head: "Last cleaned" }, { head: "Last write" }]}
          rows={tables.map((t) => ({
            key: t.table_name,
            cells: [<code key="t">{t.table_name}</code>, bytes(t.total_bytes), num(t.rows_estimate), num(t.dead_rows), t.last_vacuum ? formatIst(t.last_vacuum) : MISSING, t.last_write ? formatIst(t.last_write) : MISSING],
          }))}
        />
      </Card>
      <Card className="rounded-2xl" title="Backup"><p className="text-sm">{BACKUP_TEXT}</p></Card>
      <Card className="rounded-2xl"
        title="Processes now" padded={false}
        subtitle="The last or current query of each connection. Queries that mention a password, secret or token are hidden."
      >
        <DataTable
          empty="No other connection is open."
          columns={[{ head: "Role" }, { head: "Program" }, { head: "State" }, { head: "Query began" }, { head: "Since then", right: true }, { head: "Query" }]}
          rows={activity.map((a) => ({
            key: String(a.pid),
            cells: [a.role_name ?? MISSING, a.application || a.kind, a.state ?? MISSING, a.query_start ? formatIst(a.query_start) : MISSING,
              seconds(a.seconds), <code key="q" className="break-all">{a.query || MISSING}</code>],
          }))}
        />
      </Card>
    </>
  );
}
