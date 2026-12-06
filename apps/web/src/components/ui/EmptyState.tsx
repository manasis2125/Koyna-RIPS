import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-[6px] border border-dashed border-line-strong/70 bg-surface-2/50 px-5 py-6",
        className,
      )}
    >
      {icon ? <div className="text-ink-3">{icon}</div> : null}
      <div className="space-y-1">
        <p className="font-medium text-ink">{title}</p>
        {children ? <div className="prose-rifs max-w-[60ch] text-[13px] leading-5 text-ink-2">{children}</div> : null}
      </div>
      {action}
    </div>
  );
}
