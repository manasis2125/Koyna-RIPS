import type { DailyRow } from "../lib/api.js";
import { buildPanel, CHART, chartFrame, denseSeries, isolatedIndices, linePath, xScale, xTickIndices, type Panel } from "../lib/chart.js";
import { explainFlag, FLAG_LEGEND, flagsPresent } from "../lib/flags.js";
import { formatDayShort } from "../lib/format.js";
import { FlagToken } from "./Flags.js";
import type { DayWindow } from "../lib/range.js";

interface Series {
  key: string;
  values: Array<number | null>;
  className: string;
  fillClass: string;
  dashed: boolean;
}

function PanelAxes({ panel, left, right, labelX, tickLabelX, title }: {
  panel: Panel; left: number; right: number; labelX: number; tickLabelX: number; title: string;
}) {
  return (
    <g>
      {panel.ticks.map((t) => (
        <g key={t.value}>
          <line x1={left} x2={right} y1={t.y} y2={t.y} className="stroke-rule" strokeWidth={1} />
          <line x1={left - CHART.tickLength} x2={left} y1={t.y} y2={t.y} className="stroke-muted" strokeWidth={1} />
          <text x={tickLabelX} y={t.y} textAnchor="end" dominantBaseline="middle" className="fill-muted text-[11px] tabular-nums">
            {t.label}
          </text>
        </g>
      ))}
      <text
        x={labelX}
        y={panel.mid}
        textAnchor="middle"
        dominantBaseline="hanging"
        transform={`rotate(${CHART.axisLabelRotate} ${labelX} ${panel.mid})`}
        className="fill-ink text-[11px]"
      >
        {title}
      </text>
    </g>
  );
}

function SeriesMarks({ s, x, y }: { s: Series; x: (i: number) => number; y: (v: number) => number }) {
  return (
    <g>
      <path
        d={linePath(s.values, x, y)}
        fill="none"
        className={s.className}
        strokeWidth={CHART.lineWidth}
        strokeDasharray={s.dashed ? CHART.derivedDash : undefined}
        strokeLinejoin="round"
      />
      {isolatedIndices(s.values).map((i) => (
        <circle key={i} cx={x(i)} cy={y(s.values[i]!)} r={CHART.dotRadius} className={s.fillClass} />
      ))}
    </g>
  );
}

/**
 * Two panels: level (m) on top; CWC FIN (solid) and derived inflow (dashed) below, both m³/s.
 * Every calendar day gets a slot, so a missing day or a null value breaks the line; nothing is interpolated.
 */
export function HistoryChart({ rows, window, methodVersion }: { rows: DailyRow[]; window: DayWindow; methodVersion: string }) {
  const first = rows.reduce((m, r) => (r.day < m ? r.day : m), window.to);
  const days = denseSeries(rows, first < window.from ? window.from : first, window.to);
  const frame = chartFrame();
  const x = xScale(days.length, frame.left, frame.right);

  const level: Series = { key: "level", values: days.map((d) => d.row?.level_m ?? null), className: "stroke-ink", fillClass: "fill-ink", dashed: false };
  const fin: Series = { key: "fin", values: days.map((d) => d.row?.inflow_measured_cumecs ?? null), className: "stroke-accent", fillClass: "fill-accent", dashed: false };
  const derived: Series = { key: "derived", values: days.map((d) => d.row?.inflow_derived_cumecs ?? null), className: "stroke-accent", fillClass: "fill-accent", dashed: true };
  const flagged = days.flatMap((d, i) =>
    d.row && d.row.inflow_derived_cumecs !== null && (d.row.inflow_derived_flags?.length ?? 0) > 0 ? [i] : [],
  );

  const legendFlags = flagsPresent(flagged.map((i) => days[i]!.row!));

  const levelPanel = buildPanel(level.values, frame.tops[0]);
  const flowPanel = buildPanel([...fin.values, ...derived.values], frame.tops[1]);
  const xAxisY = frame.tops[1] + CHART.panelHeight;
  const ticks = xTickIndices(days.length, CHART.xTicks);

  const empty = (top: number, text: string) => (
    <text x={frame.centerX} y={top + frame.panelMidOffset} textAnchor="middle" className="fill-muted text-[12px]">
      {text}
    </text>
  );

  return (
    <figure className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        role="img"
        aria-label="Daily reservoir level, and CWC measured and derived inflow"
        className="h-auto w-full max-w-[760px]"
      >
        {levelPanel ? (
          <>
            <PanelAxes panel={levelPanel} left={frame.left} right={frame.right} labelX={frame.axisLabelX} tickLabelX={frame.tickLabelX} title="Level (m)" />
            <SeriesMarks s={level} x={x} y={levelPanel.y} />
          </>
        ) : (
          empty(frame.tops[0], "No level readings in this range")
        )}
        {flowPanel ? (
          <>
            <PanelAxes panel={flowPanel} left={frame.left} right={frame.right} labelX={frame.axisLabelX} tickLabelX={frame.tickLabelX} title="Inflow (m³/s)" />
            <SeriesMarks s={fin} x={x} y={flowPanel.y} />
            <SeriesMarks s={derived} x={x} y={flowPanel.y} />
            {flagged.map((i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={flowPanel.y(derived.values[i]!)}
                r={CHART.markerRadius}
                className="fill-paper stroke-fresh-red"
                strokeWidth={CHART.lineWidth}
              >
                <title>
                  {`${days[i]!.day}: ${days[i]!.row!.inflow_derived_flags!.map((f) => `${f} — ${explainFlag(f).text}`).join(" | ")}`}
                </title>
              </circle>
            ))}
          </>
        ) : (
          empty(frame.tops[1], "No inflow values in this range")
        )}
        <line x1={frame.left} x2={frame.right} y1={xAxisY} y2={xAxisY} className="stroke-muted" strokeWidth={1} />
        {ticks.map((i) => (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={xAxisY} y2={xAxisY + CHART.tickLength} className="stroke-muted" strokeWidth={1} />
            <text x={x(i)} y={xAxisY + CHART.tickLength + CHART.labelGap} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"} dominantBaseline="hanging" className="fill-muted text-[11px] tabular-nums">
              {formatDayShort(days[i]!.day)}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink">
          <li className="flex items-center gap-2">
            <svg width={CHART.legendSwatch} height={CHART.legendHeight} aria-hidden="true" className="overflow-visible">
              <line x1={0} x2={CHART.legendSwatch} y1={CHART.legendMid} y2={CHART.legendMid} className="stroke-ink" strokeWidth={CHART.lineWidth} />
            </svg>
            Level — measured (CWC HHS)
          </li>
          <li className="flex items-center gap-2">
            <svg width={CHART.legendSwatch} height={CHART.legendHeight} aria-hidden="true" className="overflow-visible">
              <line x1={0} x2={CHART.legendSwatch} y1={CHART.legendMid} y2={CHART.legendMid} className="stroke-accent" strokeWidth={CHART.lineWidth} />
            </svg>
            Inflow — measured (CWC FIN)
          </li>
          <li className="flex items-center gap-2">
            <svg width={CHART.legendSwatch} height={CHART.legendHeight} aria-hidden="true" className="overflow-visible">
              <line x1={0} x2={CHART.legendSwatch} y1={CHART.legendMid} y2={CHART.legendMid} className="stroke-accent" strokeWidth={CHART.lineWidth} strokeDasharray={CHART.derivedDash} />
            </svg>
            Inflow — derived (our water balance, {methodVersion})
          </li>
          <li className="flex items-center gap-2">
            <svg width={CHART.legendSwatch} height={CHART.legendHeight} aria-hidden="true" className="overflow-visible">
              <circle cx={CHART.legendCenterX} cy={CHART.legendMid} r={CHART.markerRadius} className="fill-paper stroke-fresh-red" strokeWidth={CHART.lineWidth} />
            </svg>
            {FLAG_LEGEND}
            {legendFlags.length > 0 ? (
              <span>
                {": "}
                {legendFlags.map((f, i) => (
                  <span key={f}>
                    {i > 0 ? ", " : null}
                    <FlagToken flag={f} />
                  </span>
                ))}
              </span>
            ) : null}
          </li>
          <li className="text-muted">Gaps are missing data, not zero.</li>
        </ul>
      </figcaption>
    </figure>
  );
}
