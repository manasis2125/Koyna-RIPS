import Link from "next/link";
import { NOT_FOUND_CODE } from "@/lib/ui";
import { BrandMark } from "@/components/layout/BrandMark";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <span className="inline-flex size-10 items-center justify-center rounded-[7px] bg-brand text-bg">
        <BrandMark className="size-6" />
      </span>
      <p className="mt-5 font-mono text-[12px] text-ink-3">{NOT_FOUND_CODE}</p>
      <h1 className="mt-1 text-[2rem]">This page does not exist</h1>
      <p className="mt-2 max-w-[44ch] text-[13px] leading-6 text-ink-2">
        The link may be old, or the page may not be built yet. Nothing is shown in its place.
      </p>
      <div className="mt-6 flex gap-3">
        <Link href="/" className="rounded-[4px] bg-brand px-3 py-2 text-[13px] font-medium text-bg">
          Reservoir overview
        </Link>
        <Link href="/about" className="rounded-[4px] border border-line px-3 py-2 text-[13px] text-ink-2">
          About the project
        </Link>
      </div>
    </div>
  );
}
