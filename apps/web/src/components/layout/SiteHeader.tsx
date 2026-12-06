import Link from "next/link";
import { FreshnessPill } from "./FreshnessPill";
import { SiteNav } from "./SiteNav";
import { ThemeToggle } from "./ThemeToggle";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <rect x="3" y="4" width="3.6" height="16" rx="1" fill="currentColor" />
      <path d="M9.5 8h11M9.5 12h11M9.5 16h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header
      data-print="hide"
      className="sticky top-0 z-50 border-b border-line bg-bg/85 backdrop-blur-md"
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>
      <div className="shell flex h-14 items-center gap-4">
        <Link href="/" className="flex items-center gap-2.5 text-ink">
          <span className="inline-flex size-7 items-center justify-center rounded-[5px] bg-brand text-bg">
            <BrandMark className="size-[18px]" />
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-[15px] font-semibold tracking-tight">Koyna RIFS</span>
            <span className="hidden text-[11.5px] text-ink-3 lg:inline">Shivsagar reservoir</span>
          </span>
        </Link>

        <div className="hidden md:block">
          <SiteNav />
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <FreshnessPill />
          <ThemeToggle />
          <Link
            href="/login"
            className="hidden h-8 items-center rounded-[4px] border border-line px-2.5 text-[12px] text-ink-2 transition-colors hover:border-line-strong hover:text-ink sm:inline-flex"
          >
            Sign in
          </Link>
        </div>
      </div>

      <div className="border-t border-line md:hidden">
        <SiteNav variant="mobile" />
      </div>
    </header>
  );
}
