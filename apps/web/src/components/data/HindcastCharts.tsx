import { num } from "@/lib/format";
import type { HindcastRow, RainBiasRow } from "@/lib/data/forecast";

export function HindcastSkillChart({
  hindcast,
  persistence,
}: {
  hindcast: HindcastRow[];
  persistence: { leadDay: number; kge: number }[];
}) {
  const W = 540;
  const H = 225;
  const m = { top: 16, right: 16, bottom: 28, left: 42 };
  const iW = W - m.left - m.right;
  const iH = H - m.top - m.bottom;

  const seriesDefs = [
    {
      label: "ECMWF IFS (bias-corrected)",
      color: "var(--primary)",
      dash: undefined,
      pts: hindcast.filter((r) => r.model === "ecmwf_ifs025" && r.rain === "lead-corrected k"),
    },
    {
      label: "ECMWF IFS (uncorrected lead)",
      color: "var(--data-inflow)",
      dash: "4 3",
      pts: hindcast.filter((r) => r.model === "ecmwf_ifs025" && r.rain === "archive m only"),
    },
    {
      label: "GFS Global (bias-corrected)",
      color: "var(--data-outflow)",
      dash: "2 3",
      pts: hindcast.filter((r) => r.model === "gfs_global" && r.rain === "lead-corrected k"),
    },
  ];

  const x = (lead: number) => m.left + (lead / 3) * iW;
  const y = (kge: number) => m.top + iH - Math.max(0, Math.min(1, kge)) * iH;

  const persistPath = persistence.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.leadDay).toFixed(1)},${y(p.kge).toFixed(1)}`).join(" ");

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {seriesDefs.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-0.5 w-3.5"
              style={{
                backgroundColor: s.dash ? "transparent" : s.color,
                borderBottom: s.dash ? `2px dashed ${s.color}` : undefined,
              }}
            />
            <span>{s.label}</span>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-0.5 w-3.5 border-b-2 border-dotted border-line-strong" />
          <span>Persistence baseline</span>
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Inflow forecast skill by lead day">
        {[0.2, 0.4, 0.6, 0.8, 1.0].map((v) => (
          <g key={v}>
            <line x1={m.left} x2={m.left + iW} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeDasharray="2 4" />
            <text x={m.left - 6} y={y(v) + 3.5} textAnchor="end" className="tnum fill-muted-foreground font-mono text-[10px]">
              {v.toFixed(1)}
            </text>
          </g>
        ))}

        <path d={persistPath} fill="none" stroke="var(--line-strong)" strokeWidth={1.75} strokeDasharray="2 3" />
        {persistence.map((p) => (
          <circle key={`p-${p.leadDay}`} cx={x(p.leadDay)} cy={y(p.kge)} r={2.5} fill="var(--line-strong)" />
        ))}

        {seriesDefs.map((s) => {
          const sorted = [...s.pts].sort((a, b) => a.leadDay - b.leadDay);
          if (sorted.length === 0) return null;
          const d = sorted.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.leadDay).toFixed(1)},${y(p.kge).toFixed(1)}`).join(" ");
          return (
            <g key={s.label}>
              <path d={d} fill="none" stroke={s.color} strokeWidth={2.25} strokeDasharray={s.dash} />
              {sorted.map((p) => (
                <circle key={`${s.label}-${p.leadDay}`} cx={x(p.leadDay)} cy={y(p.kge)} r={3.5} fill={s.color} />
              ))}
            </g>
          );
        })}

        {[0, 1, 2, 3].map((lead) => (
          <text
            key={lead}
            x={x(lead)}
            y={H - 8}
            textAnchor={lead === 0 ? "start" : lead === 3 ? "end" : "middle"}
            className="fill-muted-foreground font-mono text-[10.5px]"
          >
            +{lead * 24}h (Day {lead})
          </text>
        ))}
        <line x1={m.left} x2={m.left + iW} y1={m.top + iH} y2={m.top + iH} stroke="var(--line-strong)" />
      </svg>
    </div>
  );
}

export function RainBiasChart({ rows }: { rows: RainBiasRow[] }) {
  const ecmwf = rows.filter((r) => r.model === "ecmwf_ifs025").sort((a, b) => a.leadDay - b.leadDay);
  const gfs = rows.filter((r) => r.model === "gfs_global").sort((a, b) => a.leadDay - b.leadDay);

  return (
    <div className="space-y-5">
      {[
        { title: "ECMWF IFS 0.25° (Primary)", data: ecmwf, color: "bg-primary" },
        { title: "GFS Global (Secondary)", data: gfs, color: "bg-outflow" },
      ].map((group) => (
        <div key={group.title} className="space-y-2.5">
          <div className="text-xs font-semibold text-foreground">{group.title}</div>
          {group.data.map((r) => (
            <div key={`${r.model}-${r.leadDay}`} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-muted-foreground">+{r.leadDay * 24}h lead</span>
                <span className="tnum font-mono text-[11px] text-muted-foreground">
                  Raw {num(r.testRatioRaw, 2)} → Corrected <strong className="text-foreground">{num(r.testRatioCorr, 2)}</strong> (×{num(r.k, 2)})
                </span>
              </div>
              <div className="relative h-3 w-full overflow-hidden rounded-full bg-secondary">
                <div className="absolute inset-y-0 left-[83.3%] w-px bg-foreground/40" title="Target = 1.00" />
                <div
                  className="h-full bg-muted-foreground/45"
                  style={{ width: `${Math.min(100, (r.testRatioRaw / 1.2) * 100)}%` }}
                />
                <div
                  className={`absolute top-0 bottom-0 w-2 rounded-full ${group.color}`}
                  style={{ left: `calc(${Math.min(97, (r.testRatioCorr / 1.2) * 100)}% - 4px)` }}
                />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
