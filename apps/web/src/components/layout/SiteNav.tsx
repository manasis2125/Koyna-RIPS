"use client";

import { cn } from "@/lib/cn";
import { PUBLIC_NAV } from "@/lib/site";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteNav({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className={cn(variant === "mobile" ? "overflow-x-auto" : "")}>
      <ul className={cn("flex items-center", variant === "mobile" ? "gap-1 px-3 py-2" : "gap-1")}>
        {PUBLIC_NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-8 items-center rounded-[4px] px-2.5 text-[13px] whitespace-nowrap transition-colors",
                  active ? "bg-brand-soft font-medium text-brand" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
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
