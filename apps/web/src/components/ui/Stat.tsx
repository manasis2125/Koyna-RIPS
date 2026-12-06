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
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[11px] font-medium tracking-[0.08em] text-ink-3 uppercase">{label}</span>
        {provenance}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "tnum font-mono leading-none tracking-tight",
            emphasis ? "text-[2.5rem] sm:text-[2.75rem]" : "text-[1.5rem]",
          )}
        >
          {value}
        </span>
        {unit ? <span className="text-[13px] text-ink-3">{unit}</span> : null}
      </div>
      {hint ? <div className="text-[12px] leading-4 text-ink-3">{hint}</div> : null}
    </div>
  );
}
