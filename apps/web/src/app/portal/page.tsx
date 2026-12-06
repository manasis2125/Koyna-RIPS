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
      <header className="border-b border-line bg-surface">
        <div className="shell flex h-14 items-center justify-between">
          <div className="flex items-center gap-2.5 text-ink">
            <span className="inline-flex size-7 items-center justify-center rounded-[5px] bg-brand text-bg">
              <BrandMark className="size-[18px]" />
            </span>
            <span className="text-[14px] font-semibold tracking-tight">Koyna RIFS</span>
            <span className="rounded-full border border-line px-2 py-0.5 text-[10.5px] text-ink-3">Official</span>
          </div>
          <Link href="/" className="text-[12px] text-ink-2 hover:text-ink">
            Public site
          </Link>
        </div>
      </header>

      <div className="shell py-8">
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
