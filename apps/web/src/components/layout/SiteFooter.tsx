import { DISCLAIMER, SITE } from "@/lib/site";
import Link from "next/link";

export function SiteFooter() {
  return (
    <footer data-print="hide" className="mt-8 border-t bg-card px-4 py-8 text-xs text-muted-foreground sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-[1440px] gap-6 md:grid-cols-3">
        <div className="space-y-2">
          <div className="text-sm font-semibold text-foreground">{SITE.longName}</div>
          <p className="leading-5">{DISCLAIMER}</p>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold text-foreground">Data &amp; Method Provenance</div>
          <p>CWC FFS 032-UKDPUNE (Measured) · Water Balance wb-1.2 (Derived, NSE 0.87)</p>
          <p>GR4J + ECMWF IFS × 1.49 (Val KGE 0.76) · Hydraulics hyd-1.0 (Unvalidated)</p>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold text-foreground">Recommended Citation</div>
          <p className="rounded-md border bg-muted/50 p-2 font-mono text-[11px] text-foreground select-all">
            Koyna RIFS (2026). Shivsagar Reservoir Water-Balance &amp; 90h Inflow Observatory. CWC FFS 032-UKDPUNE.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/about" className="hover:text-foreground hover:underline">About</Link>
            <Link href="/api" className="hover:text-foreground hover:underline">API</Link>
            <Link href="/login" className="hover:text-foreground hover:underline">Sign in</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
