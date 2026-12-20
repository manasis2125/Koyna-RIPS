import { DataTable, LoadError, PageTitle } from "@/components/admin/parts";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { bytes, seconds } from "@/lib/admin/copy";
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
      <Card
        title="Tables" padded={false}
        subtitle="Row counts are the database's own estimate. A dash means it has not counted yet, or the table records no write time."
      >
        <DataTable
          empty="No tables."
          columns={[{ head: "Table" }, { head: "Size", right: true }, { head: "Rows, estimate", right: true }, { head: "Last write" }]}
          rows={tables.map((t) => ({
            key: t.table_name,
            cells: [<code key="t">{t.table_name}</code>, bytes(t.total_bytes), num(t.rows_estimate), t.last_write ? formatIst(t.last_write) : MISSING],
          }))}
        />
      </Card>
      <Card
        title="Connections now" padded={false}
        subtitle="The last or current query of each connection. Queries that mention a password, secret or token are hidden."
      >
        <DataTable
          empty="No other connection is open."
          columns={[{ head: "Role" }, { head: "Program" }, { head: "State" }, { head: "Query began" }, { head: "Since then", right: true }, { head: "Query" }]}
          rows={activity.map((a) => ({
            key: String(a.pid),
            cells: [a.role_name ?? MISSING, a.application || MISSING, a.state ?? MISSING, a.query_start ? formatIst(a.query_start) : MISSING,
              seconds(a.seconds), <code key="q" className="break-all">{a.query || MISSING}</code>],
          }))}
        />
      </Card>
    </>
  );
}
