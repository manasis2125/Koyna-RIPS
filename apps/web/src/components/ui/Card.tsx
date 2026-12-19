import { ShadcnCard } from "@/components/ui/shadcn-card";
import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

export function Card({
  section,
  title,
  subtitle,
  actions,
  children,
  className,
  padded = true,
}: {
  section?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <ShadcnCard className={cn("min-w-0 overflow-hidden", className)}>
      {title || actions || section ? (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-5 py-3.5">
          <div className="min-w-0">
            {section ? (
              <div className="mb-0.5 text-[11px] font-medium text-muted-foreground">{section}</div>
            ) : null}
            {title ? <h2 className="text-sm font-semibold text-foreground">{title}</h2> : null}
            {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn(padded && "p-5")}>{children}</div>
    </ShadcnCard>
  );
}
