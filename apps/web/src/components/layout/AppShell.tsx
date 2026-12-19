"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { UnitToggle } from "@/components/layout/UnitToggle";
import type { FreshnessSnapshot } from "@/components/layout/FreshnessPill";
import { cn } from "@/lib/cn";
import { PUBLIC_NAV, SITE } from "@/lib/site";
import {
  Activity,
  BookOpen,
  CloudRain,
  Code2,
  Droplets,
  Gauge,
  LogIn,
  Map as MapIcon,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const NAV_ICONS: Record<string, ReactNode> = {
  "/": <Gauge className="size-4 shrink-0" />,
  "/forecast": <TrendingUp className="size-4 shrink-0" />,
  "/rainfall": <CloudRain className="size-4 shrink-0" />,
  "/watershed": <MapIcon className="size-4 shrink-0" />,
  "/hydraulics": <Droplets className="size-4 shrink-0" />,
  "/about": <BookOpen className="size-4 shrink-0" />,
  "/api": <Code2 className="size-4 shrink-0" />,
};

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={className}>
      <path d="M3 20V5h3.5L11 20H3Z" fill="currentColor" />
      <path d="M11.5 10h9.5M11.5 14h9.5M11.5 18h9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function SidebarLinks({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label="Observatory sections" className="flex-1 space-y-1 px-2 py-3">
      {PUBLIC_NAV.map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              collapsed && "justify-center px-2",
            )}
          >
            {NAV_ICONS[item.href] ?? <Activity className="size-4 shrink-0" />}
            {!collapsed ? <span className="truncate">{item.label}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({
  freshness,
  footer,
  children,
}: {
  freshness: FreshnessSnapshot;
  footer: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const activeItem = PUBLIC_NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)));

  return (
    <div className="flex min-h-dvh w-full overflow-x-hidden bg-background text-foreground">
      {/* Desktop Collapsible Sidebar */}
      <aside
        data-print="hide"
        className={cn(
          "hidden lg:flex lg:shrink-0 lg:flex-col lg:border-r lg:bg-card lg:transition-[width] lg:duration-200",
          collapsed ? "lg:w-[68px]" : "lg:w-64",
        )}
      >
        <div className="flex h-14 items-center justify-between border-b px-3.5">
          <Link href="/" className={cn("flex items-center gap-2.5 overflow-hidden", collapsed && "mx-auto")}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BrandMark className="size-4" />
            </span>
            {!collapsed ? (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold leading-tight">{SITE.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">Shivsagar Dam</div>
              </div>
            ) : null}
          </Link>
        </div>

        <SidebarLinks collapsed={collapsed} />

        <div className="mt-auto space-y-3 border-t p-3">
          {!collapsed ? (
            <div className="rounded-md border bg-muted/50 p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 font-medium text-foreground">
                <span>Shivsagar Dam</span>
                <span
                  className={cn(
                    "size-2 rounded-full",
                    freshness.state === "fresh"
                      ? "bg-ok"
                      : freshness.state === "stale"
                        ? "bg-warn"
                        : "bg-destructive",
                  )}
                />
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{freshness.label}</div>
              <div className="mt-1.5 text-[11px] text-muted-foreground">Live forecast feed: coming soon</div>
            </div>
          ) : null}

          <div className={cn("flex items-center gap-2", collapsed ? "flex-col" : "justify-between")}>
            {!collapsed ? (
              <Button variant="outline" size="sm" asChild className="flex-1 justify-start text-xs">
                <Link href="/login">
                  <LogIn className="size-3.5" />
                  <span>Official sign in</span>
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="icon" asChild className="h-8 w-8" title="Official sign in">
                <Link href="/login">
                  <LogIn className="size-3.5" />
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="h-8 w-8 shrink-0"
            >
              {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Responsive Top Bar */}
        <header
          data-print="hide"
          className="sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/80 lg:px-6"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {/* Mobile Sheet Drawer Trigger */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" className="h-8 w-8 lg:hidden" aria-label="Open navigation">
                  <Menu className="size-4" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0">
                <SheetHeader className="border-b px-4 py-3.5">
                  <SheetTitle className="flex items-center gap-2.5">
                    <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                      <BrandMark className="size-4" />
                    </span>
                    <span>{SITE.name}</span>
                  </SheetTitle>
                </SheetHeader>
                <div className="flex flex-1 flex-col justify-between overflow-y-auto">
                  <SidebarLinks onNavigate={() => setMobileOpen(false)} />
                  <div className="space-y-3 border-t p-4">
                    <div className="rounded-md border bg-muted/50 p-3 text-xs">
                      <div className="font-medium text-foreground">Shivsagar Dam · Koyna</div>
                      <div className="mt-0.5 text-muted-foreground">{freshness.label}</div>
                      <div className="mt-1 text-muted-foreground">Live forecast feed: coming soon</div>
                    </div>
                    <Button variant="outline" size="sm" asChild className="w-full justify-start">
                      <Link href="/login" onClick={() => setMobileOpen(false)}>
                        <LogIn className="size-3.5" />
                        <span>Official sign in</span>
                      </Link>
                    </Button>
                  </div>
                </div>
              </SheetContent>
            </Sheet>

            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold text-foreground lg:hidden">{SITE.name}</span>
              <span className="hidden text-sm font-semibold text-foreground lg:inline">
                {activeItem?.label ?? "Observatory"}
              </span>
              <Separator orientation="vertical" className="hidden h-4 sm:block" />
              <Badge
                variant={freshness.state === "fresh" ? "ok" : "warn"}
                className="hidden sm:inline-flex"
              >
                {freshness.label}
              </Badge>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <UnitToggle />
            <ThemeToggle />
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          <div className="mx-auto w-full min-w-0 max-w-[1440px]">{children}</div>
        </main>

        {footer}
      </div>
    </div>
  );
}
