import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

export function Stat({
  label,
  value,
  unit,
  provenance,
  hint,
  emphasis = false,
  className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  provenance?: ReactNode;
  hint?: ReactNode;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border bg-card p-4 shadow-xs flex min-w-0 flex-col justify-between gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {provenance}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "tnum font-semibold tracking-tight text-foreground",
            emphasis ? "text-3xl" : "text-2xl",
          )}
        >
          {value}
        </span>
        {unit ? <span className="text-xs font-medium text-muted-foreground">{unit}</span> : null}
      </div>
      {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}
