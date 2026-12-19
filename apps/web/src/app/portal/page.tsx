import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/layout/SiteHeader";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";

export const metadata: Metadata = {
  title: "Official portal",
  robots: { index: false, follow: false },
};

export default function PortalPage() {
  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5 text-foreground">
            <span className="inline-flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BrandMark className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">Koyna RIFS</span>
            <span className="rounded-md border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Official</span>
          </div>
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
            Public site
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-[1.9rem]">Official portal</h1>
        <p className="mt-1 max-w-[60ch] text-[13px] leading-6 text-ink-2">
          Read-only detailed history, exports and event dossiers for invited officials.
        </p>
        <Banner variant="info" className="mt-5" title="Not built">
          This area opens after Neon Auth and the published views exist. It will never expose raw CWC records or the
          audit log.
        </Banner>
        <EmptyState className="mt-6" title="No content yet">
          <p>Nothing is stubbed with sample data. When the portal is enabled it will read only from published views.</p>
        </EmptyState>
      </div>
    </div>
  );
}
