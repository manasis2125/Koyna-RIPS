"use client";

import { useVolumeUnit } from "@/components/layout/UnitContext";
import { cn } from "@/lib/cn";

export function UnitToggle({ className }: { className?: string }) {
  const { unit, setUnit } = useVolumeUnit();

  return (
    <div
      role="group"
      aria-label="Volume unit"
      title="Switch reservoir volume units between Million Cubic Metres (MCM) and Thousand Million Cubic Feet (TMC)"
      className={cn("inline-flex h-8 items-center rounded-md border bg-muted p-0.5 text-xs font-medium", className)}
    >
      {(["MCM", "TMC"] as const).map((u) => (
        <button
          key={u}
          type="button"
          onClick={() => setUnit(u)}
          aria-pressed={unit === u}
          className={cn(
            "h-full rounded-[5px] px-2.5 transition-all",
            unit === u
              ? "bg-card text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {u}
        </button>
      ))}
    </div>
  );
}
