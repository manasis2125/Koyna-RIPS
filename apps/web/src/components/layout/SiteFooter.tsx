import { DISCLAIMER, SITE } from "@/lib/site";
import Link from "next/link";
import { BrandMark } from "./SiteHeader";

export function SiteFooter() {
  return (
    <footer data-print="hide" className="mt-16 border-t border-line bg-surface">
      <div className="shell grid gap-10 py-12 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5 text-ink">
            <span className="inline-flex size-7 items-center justify-center rounded-[5px] bg-brand text-bg">
              <BrandMark className="size-[18px]" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">{SITE.longName}</span>
          </div>
          <p className="mt-3 max-w-[46ch] text-[13px] leading-6 text-ink-2">{SITE.tagline}</p>
          <p className="mt-3 max-w-[52ch] text-[11.5px] leading-5 text-ink-3">{DISCLAIMER}</p>
        </div>

        <div>
          <h2 className="text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">Data</h2>
          <ul className="mt-3 space-y-2 text-[12.5px] text-ink-2">
            <li>
              <span className="font-mono text-[11.5px] text-ink-3">CWC FFS</span> · station 032-UKDPUNE
            </li>
            <li>Mass-consistent reservoir curve</li>
            <li>ECMWF IFS · forecast forcing</li>
            <li>GR4J · lumped daily model</li>
          </ul>
        </div>

        <div>
          <h2 className="text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">Project</h2>
          <ul className="mt-3 space-y-2 text-[12.5px]">
            <li>
              <Link href="/about" className="text-ink-2 hover:text-ink">
                Method and limitations
              </Link>
            </li>
            <li>
              <Link href="/about#status" className="text-ink-2 hover:text-ink">
                Data status and corrections
              </Link>
            </li>
            <li>
              <Link href="/api" className="text-ink-2 hover:text-ink">
                API and downloads
              </Link>
            </li>
            <li>
              <Link href="/login" className="text-ink-3 hover:text-ink">
                Official sign in
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-line">
        <div className="shell flex flex-col gap-2 py-4 text-[11px] text-ink-3 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Academic project · Independent of CWC and the Government of Maharashtra · Not an official warning service
          </p>
          <p className="font-mono">Koyna RIFS · 2026</p>
        </div>
      </div>
    </footer>
  );
}
