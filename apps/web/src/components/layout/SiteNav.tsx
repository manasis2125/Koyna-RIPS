"use client";

import { cn } from "@/lib/cn";
import { PUBLIC_NAV } from "@/lib/site";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export function SiteNav({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const unit = searchParams.get("unit");
  const suffix = unit === "TMC" ? "?unit=TMC" : "";

  return (
    <nav aria-label="Primary" className={cn(variant === "mobile" ? "overflow-x-auto" : "")}>
      <ul className={cn("flex items-center", variant === "mobile" ? "gap-0 px-2" : "gap-1")}>
        {PUBLIC_NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={`${item.href}${suffix}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 items-center border-b-2 px-3 font-mono text-[11.5px] tracking-[0.04em] whitespace-nowrap uppercase transition-colors",
                  active
                    ? "border-brand font-semibold text-ink"
                    : "border-transparent text-ink-3 hover:border-line-strong hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
