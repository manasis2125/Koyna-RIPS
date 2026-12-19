"use client";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { num } from "@/lib/format";
import { Download, LineChart, Table2 } from "lucide-react";
import type { ReactNode } from "react";

export interface TableColumn<T> {
  key: keyof T & string;
  label: string;
  align?: "left" | "right";
  digits?: number;
}

function escapeCsv(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DataViewFrame<T extends Record<string, unknown>>({
  rows,
  columns,
  filename,
  provenanceNote,
  children,
  controls,
  className,
}: {
  rows: T[];
  columns: TableColumn<T>[];
  filename: string;
  provenanceNote: string;
  children: ReactNode;
  controls?: ReactNode;
  className?: string;
}) {
  const downloadCsv = () => {
    const header = columns.map((c) => escapeCsv(c.label)).join(",");
    const body = rows.map((r) => columns.map((c) => escapeCsv(r[c.key])).join(",")).join("\n");
    triggerDownload(`${filename}.csv`, `# ${provenanceNote}\n${header}\n${body}\n`, "text/csv;charset=utf-8");
  };

  const downloadJson = () => {
    const payload = {
      source: "Koyna RIFS (CWC FFS 032-UKDPUNE / derived products)",
      provenance: provenanceNote,
      exportedAt: new Date().toISOString(),
      count: rows.length,
      rows,
    };
    triggerDownload(`${filename}.json`, `${JSON.stringify(payload, null, 2)}\n`, "application/json;charset=utf-8");
  };

  return (
    <Tabs defaultValue="chart" className={cn("w-full min-w-0", className)}>
      <div data-print="hide" className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex flex-wrap items-center gap-2">{controls}</div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <TabsList>
            <TabsTrigger value="chart" className="gap-1.5 px-2.5">
              <LineChart className="size-3.5" aria-hidden />
              <span>Chart</span>
            </TabsTrigger>
            <TabsTrigger value="table" className="gap-1.5 px-2.5">
              <Table2 className="size-3.5" aria-hidden />
              <span>Table ({rows.length})</span>
            </TabsTrigger>
          </TabsList>

          <Button type="button" variant="outline" size="sm" onClick={downloadCsv} disabled={rows.length === 0} className="px-2.5">
            <Download className="size-3.5" aria-hidden />
            <span>CSV</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={downloadJson} disabled={rows.length === 0} className="px-2.5">
            <Download className="size-3.5" aria-hidden />
            <span>JSON</span>
          </Button>
        </div>
      </div>

      <TabsContent value="chart" className="mt-0">
        {children}
      </TabsContent>

      <TabsContent value="table" className="mt-0">
        <div className="max-h-[420px] overflow-auto rounded-md border bg-card">
          <Table className="min-w-[560px]">
            <TableHeader className="sticky top-0 bg-muted">
              <TableRow>
                {columns.map((c) => (
                  <TableHead key={c.key} className={cn(c.align === "right" && "text-right")}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...rows].reverse().map((r, i) => (
                <TableRow key={i}>
                  {columns.map((c) => {
                    const val = r[c.key];
                    const rendered =
                      c.digits !== undefined && typeof val === "number"
                        ? num(val, c.digits)
                        : val === null || val === undefined || val === ""
                          ? "—"
                          : String(val);
                    return (
                      <TableCell
                        key={c.key}
                        className={cn("tnum font-mono", c.align === "right" ? "text-right" : "text-left")}
                      >
                        {rendered}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>
    </Tabs>
  );
}
