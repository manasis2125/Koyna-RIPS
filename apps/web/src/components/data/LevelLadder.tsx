import { cn } from "@/lib/cn";
import { num } from "@/lib/format";

export interface LadderLevels {
  level: number;
  frl: number;
  mwl: number;
  mddl: number;
  spillwayCrest: number;
  topOfBund: number;
}

/**
 * The Ladder — the signature component.
 *
 * A vertical scale over the operationally relevant range (spillway crest → top of bund) with the
 * current level as a filled column. It turns "654.43 m" into a physical situation in one glance, and
 * it is the only place the public site raises its voice: above FRL the fill turns amber, above MWL red.
 *
 * The dead-storage range (MDDL 609.6 m) is deliberately not drawn: compressing 45 m of empty reservoir
 * into the same axis would flatten the 5 m that actually matter during a flood.
 */
export function LevelLadder({ levels, className }: { levels: LadderLevels; className?: string }) {
  const min = levels.spillwayCrest - 1;
  const max = levels.topOfBund;
  const span = max - min;
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - min) / span) * 100));

  const fillTone = levels.level >= levels.mwl ? "var(--danger)" : levels.level >= levels.frl ? "var(--warn)" : "var(--data-level)";

  const marks = [
    { label: "Top of bund", value: levels.topOfBund, strong: false },
    { label: "MWL", value: levels.mwl, strong: true },
    { label: "FRL", value: levels.frl, strong: true },
    { label: "Spillway crest", value: levels.spillwayCrest, strong: false },
  ];

  const status =
    levels.level >= levels.mwl
      ? "above maximum water level"
      : levels.level >= levels.frl
        ? "above full reservoir level"
        : "below full reservoir level";

  return (
    <div className={cn("w-full", className)}>
      <div
        role="img"
        aria-label={`Reservoir level ${levels.level.toFixed(2)} metres, ${status}. Full reservoir level ${levels.frl.toFixed(2)} metres, maximum water level ${levels.mwl.toFixed(2)} metres.`}
        className="relative h-[340px] pl-7"
      >
        {/* track */}
        <div aria-hidden className="absolute inset-y-0 left-0 w-3 overflow-hidden rounded-[3px] border border-line bg-surface-2">
          {/* flood-storage band, FRL → MWL */}
          <div
            className="absolute inset-x-0 bg-warn/25"
            style={{ bottom: `${pct(levels.frl)}%`, height: `${pct(levels.mwl) - pct(levels.frl)}%` }}
          />
          <div className="absolute inset-x-0 bottom-0" style={{ height: `${pct(levels.level)}%`, backgroundColor: fillTone }} />
        </div>
        {/* current level */}
        <div aria-hidden className="absolute right-0 left-0 flex items-center" style={{ bottom: `${pct(levels.level)}%` }}>
          <div className="h-[2px] w-5" style={{ backgroundColor: fillTone }} />
        </div>

        {marks.map((mark) => (
          <div
            key={mark.label}
            className="absolute right-0 left-0 flex translate-y-1/2 items-center gap-2"
            style={{ bottom: `${pct(mark.value)}%` }}
          >
            <div className={cn("h-px w-3", mark.strong ? "bg-line-strong" : "bg-line")} />
            <span className={cn("text-[11px]", mark.strong ? "font-medium text-ink-2" : "text-ink-3")}>{mark.label}</span>
            <span className={cn("tnum ml-auto font-mono text-[11px]", mark.strong ? "text-ink-2" : "text-ink-3")}>
              {num(mark.value, 2)}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 border-t border-line pt-2 text-[11px] leading-4 text-ink-3">
        Scale: spillway crest to top of bund. Dead storage (MDDL {num(levels.mddl, 2)} m) is not shown.
      </p>
    </div>
  );
}
