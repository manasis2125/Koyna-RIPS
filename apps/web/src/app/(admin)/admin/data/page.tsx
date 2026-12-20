import { DataTable, LoadError, PageTitle } from "@/components/admin/parts";
import { Card } from "@/components/ui/Card";
import { adminGet } from "@/lib/admin/api";
import { wholeNumber } from "@/lib/admin/query";
import type { DataQuality } from "@/lib/admin/types";
import { DECIMALS, formatDay, formatIst, MISSING, num } from "@/lib/format";
import { CWC_DAY_NOTE, STATION_LINE } from "@/lib/site";
import Link from "next/link";

export default async function DataPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const wanted = wholeNumber((await searchParams).year, null);
  const r = await adminGet<DataQuality>(wanted === null ? "/data" : `/data?year=${wanted}`);
  if (r.state === "error") return <LoadError error={r.error} />;
  const { years, year, days } = r.data;
  return (
    <>
      <PageTitle title="Data quality" asOf={r.meta.generated_at}>
        {STATION_LINE}. Every calendar day up to yesterday is counted. {CWC_DAY_NOTE} A dash means missing; nothing is filled in.
      </PageTitle>
      <Card className="rounded-2xl" title="Missing days by year" subtitle="Choose a year to list its days." padded={false}>
        <DataTable
          empty="No readings are stored yet."
          columns={[{ head: "Year" }, { head: "Days", right: true }, { head: "No level", label: "measured", right: true },
            { head: "No storage", label: "measured", right: true }, { head: "No release", label: "measured", right: true },
            { head: "No CWC inflow", label: "measured", right: true }, { head: "No derived inflow", label: "derived", right: true },
            { head: "Flagged days", right: true }]}
          rows={years.map((y) => ({
            key: String(y.year),
            cells: [
              <Link key="y" className="text-primary hover:underline" aria-current={y.year === year ? "true" : undefined} href={`/admin/data?year=${y.year}`}>{y.year}</Link>,
              num(y.days), num(y.missing_level), num(y.missing_storage), num(y.missing_outflow), num(y.missing_inflow_fin),
              num(y.missing_inflow_derived), num(y.flagged)],
          }))}
        />
      </Card>
      {year !== null ? (
        <Card className="rounded-2xl" title={`Missing or flagged days in ${year}`} subtitle={`${num(days.length)} days`} padded={false}>
          <DataTable
            empty="Every day is complete and unflagged."
            columns={[{ head: "CWC day" }, { head: "Level, m", label: "measured", right: true }, { head: "Storage, MCM", label: "measured", right: true },
              { head: "Release, m³/s", label: "measured", right: true }, { head: "CWC inflow, m³/s", label: "measured", right: true },
              { head: "Inflow, m³/s", label: "derived", right: true }, { head: "CWC codes and flags" }, { head: "Derived flags" }, { head: "Updated" }]}
            rows={days.map((d) => ({
              key: d.day,
              cells: [formatDay(d.day), num(d.level_m, DECIMALS.level), num(d.storage_mcm, DECIMALS.storage), num(d.outflow_cumecs, DECIMALS.flow),
                num(d.inflow_measured_cumecs, DECIMALS.flow), num(d.inflow_derived_cumecs, DECIMALS.flow), d.qc_flag ?? MISSING,
                d.inflow_derived_flags.join(", ") || MISSING, d.updated_at ? formatIst(d.updated_at) : MISSING],
            }))}
          />
        </Card>
      ) : null}
    </>
  );
}
