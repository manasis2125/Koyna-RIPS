import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/Banner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/cn";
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

/** Rounded panel of the admin area: name left, one figure right. */
export function Panel({ title, sub, right, children, className }: { title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border bg-card p-5", className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0"><h2 className="text-base font-semibold">{title}</h2>{sub ? <div className="text-sm text-muted-foreground">{sub}</div> : null}</div>
        {right ? <div className="text-sm text-muted-foreground">{right}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** Figure card with its dial beside it. */
export function StatDial({ label, value, sub, children }: { label: string; value: string; sub: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 items-start justify-between gap-3 rounded-2xl border bg-card p-5">
      <div className="min-w-0"><h2 className="text-sm text-muted-foreground">{label}</h2><p className="my-1 text-2xl font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{sub}</p></div>
      <div className="w-24 shrink-0">{children}</div>
    </section>
  );
}

export function Legend({ rows }: { rows: { name: string; value: ReactNode; color?: string }[] }) {
  return (
    <dl className="divide-y text-sm">
      {rows.map((r) => (
        <div key={r.name} className="flex items-baseline justify-between gap-3 py-1.5">
          <dt className="flex items-center gap-2 text-muted-foreground">{r.color ? <i className="size-2.5 rounded-sm" style={{ background: r.color }} /> : null}{r.name}</dt>
          <dd className="text-right tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
