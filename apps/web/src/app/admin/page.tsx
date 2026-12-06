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
      <header className="border-b border-line bg-surface">
        <div className="shell flex h-14 items-center justify-between">
          <div className="flex items-center gap-2.5 text-ink">
            <span className="inline-flex size-7 items-center justify-center rounded-[5px] bg-brand text-bg">
              <BrandMark className="size-[18px]" />
            </span>
            <span className="text-[14px] font-semibold tracking-tight">Koyna RIFS</span>
            <span className="rounded-full border border-line px-2 py-0.5 text-[10.5px] text-ink-3">Admin</span>
          </div>
          <Link href="/" className="text-[12px] text-ink-2 hover:text-ink">
            Public site
          </Link>
        </div>
      </header>

      <div className="shell py-8">
        <h1 className="text-[1.9rem]">Control room</h1>
        <p className="mt-1 text-[13px] text-ink-2">Operational console. Dense by design; no public styling here.</p>

        <Banner variant="warn" className="mt-5" title="Console not configured">
          The database schema and Neon Auth are not built, so there is nothing to show or protect yet. Modules below are
          placeholders that describe what will live there. Do not deploy this route until auth is enabled.
        </Banner>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => (
            <Card key={m.name} title={m.name} subtitle={m.detail}>
              <div className="flex items-center gap-2 text-[12px] text-ink-3">
                <span aria-hidden className="size-1.5 rounded-full bg-line-strong" />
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
