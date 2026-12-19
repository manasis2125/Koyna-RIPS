import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/layout/SiteHeader";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

const MODULES = [
  { name: "Control room", detail: "Ingest, forecast and GIS status" },
  { name: "Forecast", detail: "Cycles, scheduling, publish" },
  { name: "Data", detail: "Coverage, gaps, re-fetch" },
  { name: "QC", detail: "Flagged rows and corrections" },
  { name: "Logs", detail: "Ingest and cycle logs" },
  { name: "Validation", detail: "Hindcast and forecast verification" },
  { name: "System", detail: "Database, Worker, storage" },
  { name: "Users", detail: "Invites and roles" },
  { name: "Audit", detail: "Who changed what" },
  { name: "Settings", detail: "Thresholds and flags" },
];

export default function AdminPage() {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5 text-foreground">
            <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BrandMark className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">Koyna RIFS</span>
            <span className="rounded-md border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Admin</span>
          </div>
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
            Public site
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8">
        <h1 className="text-[1.9rem]">Control room</h1>
        <p className="mt-1 text-[13px] text-ink-2">Operational console. Dense by design; no public styling here.</p>

        <Banner variant="warn" className="mt-5" title="Console not configured">
          The database schema and Neon Auth are not built, so there is nothing to show or protect yet. Modules below are
          placeholders that describe what will live there. Do not deploy this route until auth is enabled.
        </Banner>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => (
            <Card key={m.name} title={m.name} subtitle={m.detail}>
              <div className="flex items-center gap-2 font-mono text-[11.5px] text-ink-3">
                <span aria-hidden className="size-1.5 bg-line-strong" />
                Not configured
              </div>
            </Card>
          ))}
        </div>

        <Card className="mt-4" title="Ingest log" subtitle="ops.ingest_run" padded={false}>
          <div className="px-4 py-6 font-mono text-[11.5px] text-ink-3">
            No runs recorded. The table will be append-only; failures stay visible.
          </div>
        </Card>
      </div>
    </div>
  );
}
