import { CITATION, CWC_DAY_NOTE, DISCLAIMER_TEXT, DISCLAIMER_URL, SITE, SOURCE_FALLBACK, VALIDATION_LINE } from "@/lib/site";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-8 border-t bg-card px-4 py-8 text-xs text-muted-foreground sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-[1440px] gap-6 md:grid-cols-3">
        <div className="space-y-2">
          <div className="text-sm font-semibold text-foreground">{SITE.longName}</div>
          <p className="leading-5 text-foreground">
            {DISCLAIMER_TEXT}{" "}
            <a className="text-primary underline underline-offset-2" href={DISCLAIMER_URL} rel="noopener noreferrer">
              CWC Flood Forecasting System
            </a>
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="font-semibold text-foreground">Source and method</div>
          <p>{SOURCE_FALLBACK}. {CWC_DAY_NOTE}</p>
          <p>{VALIDATION_LINE}</p>
        </div>
        <div className="space-y-1.5">
          <div className="font-semibold text-foreground">Cite as</div>
          <p className="select-all">{CITATION}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/about" className="hover:text-foreground hover:underline">About</Link>
            <Link href="/api" className="hover:text-foreground hover:underline">API</Link>
            <a href={SITE.repoUrl} className="hover:text-foreground hover:underline" rel="noopener noreferrer">Source code</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
