import { cn } from "@/lib/cn";
import { dayShort, num } from "@/lib/format";

export interface RainBar {
  date: string;
  rainMm: number | null;
}

/**
 * Daily hyetograph. Bars, not a line: rainfall is an accumulation over a day, and a line would imply
 * values in between that were never measured. Null days are gaps, not zero-height bars.
 */
export function Hyetograph({ bars, className }: { bars: RainBar[]; className?: string }) {
  const max = Math.max(1, ...bars.map((b) => b.rainMm ?? 0));
  const total = bars.reduce((sum, b) => sum + (b.rainMm ?? 0), 0);
  const wetDays = bars.filter((b) => (b.rainMm ?? 0) >= 0.1).length;
  const missing = bars.filter((b) => b.rainMm === null).length;

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-baseline justify-between gap-4 text-[11px] text-ink-3">
        <span>
          <span className="tnum font-mono text-[1.25rem] text-ink">{num(total, 0)}</span> mm total
        </span>
        <span>
          {wetDays} wet days · {missing} missing
        </span>
      </div>

      <div className="mt-3 flex h-40 items-end gap-[2px] border-b border-line-strong" role="img" aria-label={`Daily rainfall, ${num(total, 0)} millimetres total over ${bars.length} days.`}>
        {bars.map((b) => {
          if (b.rainMm === null) {
            return (
              <div key={b.date} className="relative flex-1 self-stretch" title={`${dayShort(b.date)}: not reported`}>
                <div
                  className="absolute inset-x-0 bottom-0 h-1"
                  style={{ backgroundImage: "repeating-linear-gradient(45deg, var(--line-strong) 0 2px, transparent 2px 4px)" }}
                />
              </div>
            );
          }
          const h = (b.rainMm / max) * 100;
          return (
            <div
              key={b.date}
              className="flex-1 rounded-t-[1px] bg-rain/80 hover:bg-rain"
              style={{ height: `${Math.max(b.rainMm > 0 ? 1.5 : 0, h)}%` }}
              title={`${dayShort(b.date)}: ${num(b.rainMm, 1)} mm`}
            />
          );
        })}
      </div>

      <div className="mt-1.5 flex justify-between text-[10px] text-ink-3">
        <span>{bars.length ? dayShort(bars[0]!.date) : "—"}</span>
        <span className="tnum">peak {num(max, 1)} mm/day</span>
        <span>{bars.length ? dayShort(bars.at(-1)!.date) : "—"}</span>
      </div>
    </div>
  );
}
