"use client";

import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { PUBLIC_NAV, SITE } from "@/lib/site";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="site-header" data-print="hide">
      <Link href="/" className="brand">{SITE.name}</Link>
      <nav aria-label="Pages">
        {PUBLIC_NAV.map((n) => <Link key={n.href} href={n.href} aria-current={pathname === n.href ? "page" : undefined}>{n.label}</Link>)}
      </nav>
      <ThemeToggle />
    </header>
  );
}
