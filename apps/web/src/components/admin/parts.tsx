import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/Banner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatIst } from "@/lib/format";
import type { ReactNode } from "react";

export type DataLabel = "measured" | "derived" | "forecast";

export function PageTitle({ title, children, asOf }: { title: string; children?: ReactNode; asOf?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {children ? <div className="mt-1 max-w-3xl text-sm text-muted-foreground">{children}</div> : null}
      </div>
      {asOf ? <p className="text-xs text-muted-foreground">Read at {formatIst(asOf)}</p> : null}
    </div>
  );
}

export function LoadError({ error }: { error: string }) {
  return <Banner variant="danger" title="Could not load this page">{error}. No numbers are shown.</Banner>;
}

export function RunStatus({ status, stuck }: { status: string; stuck?: boolean }) {
  if (stuck) return <Badge variant="destructive">stuck</Badge>;
  const variant = status === "ok" ? "ok" : status === "failed" ? "destructive" : "warn";
  return <Badge variant={variant}>{status}</Badge>;
}

export interface Column {
  head: ReactNode;
  label?: DataLabel;
  right?: boolean;
}

/** Plain data table: the label of each data column sits in its heading. */
export function DataTable({ columns, rows, empty }: { columns: Column[]; rows: { key: string; cells: ReactNode[] }[]; empty: string }) {
  if (rows.length === 0) return <p className="p-5 text-sm text-muted-foreground">{empty}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {columns.map((c, i) => (
            <TableHead key={i} className={c.right ? "whitespace-nowrap text-right" : "whitespace-nowrap"}>
              {c.head}
              {c.label ? <Badge variant={c.label} className="ml-1.5">{c.label}</Badge> : null}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            {r.cells.map((cell, i) => (
              <TableCell key={i} className={columns[i]?.right ? "whitespace-nowrap text-right tabular-nums" : "break-words"}>{cell}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
