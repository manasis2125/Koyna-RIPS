// no-literals: drawing geometry
"use client";

import { cn } from "@/lib/cn";
import { num } from "@/lib/format";

export interface DamSectionLevels {
  level: number;
  frl: number;
  mwl: number;
  mddl: number;
  spillwayCrest: number;
  topOfBund: number;
  gates: number;
  gateWidthM: number;
  gateHeightM: number;
}

export function DamCrossSection({ levels, className }: { levels: DamSectionLevels; className?: string }) {
  const W = 420;
  const H = 250;
  const minEl = 644;
  const maxEl = levels.topOfBund + 1.2;
  const topY = 18;
  const botY = H - 24;
  const y = (el: number) => {
    const clamped = Math.max(minEl, Math.min(maxEl, el));
    return botY - ((clamped - minEl) / (maxEl - minEl)) * (botY - topY);
  };

  const yLevel = y(levels.level);
  const yFrl = y(levels.frl);
  const yMwl = y(levels.mwl);
  const yCrest = y(levels.spillwayCrest);
  const yBund = y(levels.topOfBund);
  const yGateTop = y(levels.spillwayCrest + levels.gateHeightM);

  const fillTone =
    levels.level >= levels.mwl
      ? "var(--destructive)"
      : levels.level >= levels.frl
        ? "var(--warn)"
        : "var(--data-level)";

  const statusLabel =
    levels.level >= levels.mwl
      ? "Above MWL"
      : levels.level >= levels.frl
        ? "Flood Cushion"
        : levels.level >= levels.spillwayCrest
          ? "Above Crest (Gated)"
          : "Below Crest";

  const damX = 205;

  return (
    <div className={cn("space-y-3", className)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label={`Koyna Dam cross-section: water level ${levels.level.toFixed(2)} m (${statusLabel}).`}
      >
        <defs>
          <pattern id="flood-hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--warn)" strokeWidth="1.4" strokeOpacity="0.45" />
          </pattern>
        </defs>

        {/* Flood cushion FRL -> MWL */}
        <rect x={8} y={yMwl} width={damX - 8} height={Math.max(1, yFrl - yMwl)} fill="url(#flood-hatch)" />

        {/* Reservoir water */}
        <rect x={8} y={yLevel} width={damX - 8} height={Math.max(0, botY - yLevel)} fill={fillTone} fillOpacity={0.2} />
        <line x1={8} x2={damX} y1={yLevel} y2={yLevel} stroke={fillTone} strokeWidth={2.5} />

        {/* Concrete gravity dam + ogee spillway */}
        <path
          d={`M ${damX} ${botY} L ${damX} ${yCrest} L ${damX + 20} ${yCrest} C ${damX + 35} ${yCrest}, ${damX + 52} ${botY - 34}, ${damX + 76} ${botY} Z`}
          fill="var(--muted)"
          stroke="var(--foreground)"
          strokeOpacity={0.65}
          strokeWidth={1.5}
        />
        <rect x={damX + 2} y={yBund} width={11} height={Math.max(1, yCrest - yBund)} fill="var(--card)" stroke="var(--foreground)" strokeOpacity={0.65} strokeWidth={1.2} />
        <rect x={damX + 13} y={yGateTop} width={7} height={Math.max(1, yCrest - yGateTop)} fill="var(--primary)" fillOpacity={0.35} stroke="var(--primary)" strokeWidth={1.2} />

        {[
          { el: levels.topOfBund, label: "Top of Bund", tone: "var(--muted-foreground)", yPos: yBund },
          { el: levels.mwl, label: "MWL", tone: "var(--destructive)", yPos: yMwl },
          { el: levels.frl, label: "FRL", tone: "var(--warn)", yPos: yFrl },
          { el: levels.spillwayCrest, label: "Spillway Crest", tone: "var(--muted-foreground)", yPos: yCrest },
        ].map((m) => (
          <g key={m.label}>
            <line x1={8} x2={292} y1={m.yPos} y2={m.yPos} stroke={m.tone} strokeWidth={1} strokeDasharray="3 3" strokeOpacity={0.85} />
            <text x={298} y={m.yPos + 3.5} className="fill-muted-foreground text-[10px]">
              {m.label}
            </text>
            <text x={W - 6} y={m.yPos + 3.5} textAnchor="end" className="tnum fill-foreground font-mono text-[10px] font-medium">
              {num(m.el, 2)} m
            </text>
          </g>
        ))}

        {/* Live level badge inside water body */}
        <g>
          <rect x={12} y={Math.max(topY, yLevel - 23)} width={186} height={19} rx={4} fill="var(--card)" stroke={fillTone} strokeWidth={1.2} />
          <text x={18} y={Math.max(topY, yLevel - 23) + 13} className="tnum font-mono text-[10px] font-semibold" fill={fillTone}>
            {num(levels.level, 2)} m · {statusLabel}
          </text>
        </g>

        <line x1={8} x2={W - 6} y1={botY} y2={botY} stroke="var(--border)" strokeWidth={1.5} />
        <text x={8} y={botY + 15} className="fill-muted-foreground text-[10px]">
          Scale {minEl}–{num(maxEl, 0)} m · MDDL {num(levels.mddl, 1)} m · {levels.gates} gates ({num(levels.gateWidthM, 1)} × {num(levels.gateHeightM, 1)} m)
        </text>
      </svg>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-md border bg-muted/40 px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Freeboard to FRL</div>
          <div className="tnum font-mono font-semibold text-foreground">{num(levels.frl - levels.level, 2)} m</div>
        </div>
        <div className="rounded-md border bg-muted/40 px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Freeboard to MWL</div>
          <div className="tnum font-mono font-semibold text-foreground">{num(levels.mwl - levels.level, 2)} m</div>
        </div>
      </div>
    </div>
  );
}
