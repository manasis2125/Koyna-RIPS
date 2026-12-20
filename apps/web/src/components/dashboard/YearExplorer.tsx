// no-literals: chart geometry
"use client";

import { HeldBack, Line, YGrid } from "@/components/dashboard/ChartParts";
import { useWidth } from "@/components/dashboard/useWidth";
import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import { INFLOW_EDGES, inflowBin, niceTicks, type XY } from "@/lib/chart";
import { DECIMALS, formatDay, formatDayTick, MISSING, num, signed, mcmToTmc } from "@/lib/format";
import { COMPARE_DAYS, fromJune, MONSOON_DAYS, monsoon, MONTH_TICKS, unpack, type Day, type DayValue, type Series, type YearStats } from "@/lib/series";
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";

const HEAT = ["bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4", "bg-heat-5", "bg-heat-6", "bg-heat-7"];
const FILL = ["fill-heat-1", "fill-heat-2", "fill-heat-3", "fill-heat-4", "fill-heat-5", "fill-heat-6", "fill-heat-7"];

function Heatmap({ days, years, year, onYear }: { days: Day[]; years: number[]; year: number; onYear: (y: number) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>(1200);
  const [tip, setTip] = useState<Day | null>(null);
  const left = 46, row = W < 600 ? 24 : 27, H = years.length * row + 24, cw = (W - left) / MONSOON_DAYS;
  // Thousands of cells: drawn once per width, not on every hover.
  const cells = useMemo(() => years.map((y, k) => (
    <g key={y}>
      <rect x={left} y={k * row + 1} width={W - left} height={row - 5} className="heat-empty" />
      {monsoon(days, y).map((d, i) => d.inflow === null ? null : (
        <rect key={d.day} x={(left + i * cw).toFixed(2)} y={k * row + 1} width={(cw + 0.15).toFixed(2)} height={row - 5} className={FILL[inflowBin(d.inflow)]} />
      ))}
    </g>
  )), [days, years, W, row, cw]);
  const find = (e: PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const y = years[Math.floor((((e.clientY - b.top) / b.height) * H) / row)];
    const i = Math.floor((((e.clientX - b.left) / b.width) * W - left) / cw);
    return { y, d: y !== undefined && i >= 0 && i < MONSOON_DAYS ? monsoon(days, y)[i]! : null };
  };
  const sel = years.indexOf(year);
  return (
    <section className="panel" aria-labelledby="heat-h">
      <div className="panel-head">
        <div>
          <h2 id="heat-h">{years.length === 1 ? "One monsoon" : `${years.length} monsoons`} of inflow</h2>
          <p className="lede">How much water reached the lake each day, June to October, as measured by CWC. Empty means CWC gave no figure.</p>
        </div>
        <ul className="ramp" aria-label="Inflow colours, m³/s">
          {INFLOW_EDGES.map((e, i) => <li key={e}><i className={HEAT[i]} />{num(e)}{i === INFLOW_EDGES.length - 1 ? "+ m³/s" : ""}</li>)}
        </ul>
      </div>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="chart cursor-pointer" role="img" onPointerMove={(e) => setTip(find(e).d)} onPointerLeave={() => setTip(null)}
          onClick={(e) => { const { y } = find(e as unknown as PointerEvent<SVGSVGElement>); if (y !== undefined) onYear(y); }}
          aria-label={`Measured daily inflow for every monsoon from ${years.at(-1)} to ${years[0]}. The table further down lists the peaks and opens a year by keyboard.`}
        >
          {cells}
          {years.map((y, k) => <text key={y} x={0} y={k * row + row * 0.66} className={y === year ? "year-text font-bold" : "year-text"}>{y}</text>)}
          {sel >= 0 ? <rect x={left - 1} y={sel * row - 0.5} width={W - left} height={row - 2} className="heat-picked" /> : null}
          {MONTH_TICKS.filter((m) => m.index < MONSOON_DAYS).map((m) => <text key={m.label} x={left + m.index * cw} y={H - 5} className="axis-text">{m.label}</text>)}
        </svg>
      </div>
      <p className="tip" aria-live="polite">
        {tip ? <><b>{formatDay(tip.day)}.</b> {tip.inflow === null ? "CWC gave no inflow." : `${num(tip.inflow, DECIMALS.flow)} m³/s coming in.`}</> : "Each cell is one day. Pick a year to open it below."}
      </p>
    </section>
  );
}

function Season({ days, year, years, onYear }: { days: Day[]; year: number; years: number[]; onYear: (y: number) => void }) {
  const [ref, W] = useWidth<HTMLDivElement>(820);
  const [at, setAt] = useState<number | null>(null);
  const m = useMemo(() => monsoon(days, year), [days, year]);
  const H = 290, left = 52, top = 10, base = H - 26;
  const flows = m.flatMap((d) => [d.inflow, d.release]).filter((v) => v !== null);
  const ticks = niceTicks(0, Math.max(1, ...flows));
  const x = (i: number) => left + (i / (MONSOON_DAYS - 1)) * (W - left - 6);
  const y = (v: number) => base - (v / ticks.at(-1)!) * (base - top);
  const pts = (pick: (d: Day) => number | null): XY[] => m.map((d, i) => { const v = pick(d); return [x(i), v === null ? null : y(v)]; });
  const a = pts((d) => d.inflow), b = pts((d) => d.release);
  const d = at === null ? null : m[at]!;
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt((p) => Math.max(0, Math.min(MONSOON_DAYS - 1, (p ?? -step) + step)));
  };
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(MONSOON_DAYS - 1, Math.round(((((e.clientX - r.left) / r.width) * W - left) / (W - left - 6)) * (MONSOON_DAYS - 1)))));
  };
  return (
    <section className="panel" aria-labelledby="sea-h" id="season">
      <div className="panel-head">
        <div>
          <h2 id="sea-h">Monsoon {year}, day by day</h2>
          <p className="lede">Where inflow is above release, the lake is holding water back from the river below.</p>
        </div>
        <label className="year-pick">Year <select value={year} onChange={(e) => onYear(Number(e.target.value))}>{years.map((v) => <option key={v}>{v}</option>)}</select></label>
      </div>
      <ul className="key"><li className="k-in">Inflow</li><li className="k-out">Released</li><li className="k-held">Held back</li><li>m³/s, measured by CWC</li></ul>
      <div ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="chart" role="img" tabIndex={0} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}
          aria-label={`Measured inflow and release, June to October ${year}. Use the left and right arrow keys to read each day.`}>
          <YGrid ticks={ticks} y={y} left={left} right={W} />
          <HeldBack a={a} b={b} />
          <Line pts={b} className="text-outflow" />
          <Line pts={a} className="text-inflow" />
          {MONTH_TICKS.filter((t) => t.index < MONSOON_DAYS).map((t) => <text key={t.label} x={x(t.index)} y={H - 6} className="axis-text">{t.label}</text>)}
          {at !== null ? <line x1={x(at)} x2={x(at)} y1={top} y2={base} className="cursor-line" /> : null}
        </svg>
      </div>
      <p className="tip" aria-live="polite">
        {d ? <><b>{formatDay(d.day)}.</b> Inflow {num(d.inflow, DECIMALS.flow)}, released {num(d.release, DECIMALS.flow)} m³/s; level {num(d.level, DECIMALS.level)} m. Our own water balance: {num(d.derived, DECIMALS.flow)} m³/s.</>
          : flows.length === 0 ? "CWC gave no inflow or release for this monsoon." : "Point at or touch the chart to read a day."}
      </p>
    </section>
  );
}

function Fact({ label, v, digits, unit, note }: { label: string; v: DayValue | null; digits: number; unit: string; note?: string }) {
  return <div><dt>{label}</dt><dd>{num(v?.value, digits)} <span>{v ? unit : ""}</span><small>{v ? formatDayTick(v.day) + (note ?? "") : "No reading"}</small></dd></div>;
}

function Facts({ s, frl }: { s: YearStats; frl: number }) {
  const gap = s.peakLevel ? frl - s.peakLevel.value : 0;
  return (
    <section className="panel" aria-labelledby="facts-h">
      <h2 id="facts-h">{s.year} in numbers</h2>
      <dl className="facts">
        <Fact label="Highest daily inflow" v={s.peakInflow} digits={0} unit="m³/s" />
        <Fact label="Highest daily release" v={s.peakRelease} digits={0} unit="m³/s" />
        <Fact label="Highest level" v={s.peakLevel} digits={DECIMALS.level} unit="m" note={`, ${num(Math.abs(gap), DECIMALS.level)} m ${gap >= 0 ? "below" : "above"} full`} />
        <div>
          <dt>Change in stored water</dt>
          <dd>{signed(s.storedMcm)} <span>{s.storedMcm === null ? "" : "million m³"}</span>
            <small>{s.storedMcm === null ? "The level was not read from the start of June" : `${formatDayTick(s.storedFrom!)} to ${formatDayTick(s.storedTo!)}, ${signed(mcmToTmc(s.storedMcm), 1)} TMC`}</small>
            {s.storedMcm === null ? null : <ProvenanceMark kind="derived" text="Derived from the level" />}
          </dd>
        </div>
        <div className="wide"><dt>Days read, of {MONSOON_DAYS}</dt><dd><small>Inflow {s.inflowDays}, release {s.releaseDays}. {s.inflowDays < MONSOON_DAYS / 2 ? "With this many gaps the true peak may be missing." : ""}</small></dd></div>
      </dl>
    </section>
  );
}

function Compare({ days, years, year, frl }: { days: Day[]; years: number[]; year: number; frl: number }) {
  const [ref, W] = useWidth<HTMLDivElement>(820);
  const H = W < 600 ? 300 : 640, left = 44, top = 24, base = H - 26;
  const rows = useMemo(() => years.map((y) => ({ y, d: fromJune(days, y, COMPARE_DAYS) })), [days, years]);
  const levels = rows.flatMap((r) => r.d.map((d) => d.level)).filter((v) => v !== null);
  const ticks = niceTicks(Math.min(frl, ...levels), Math.max(frl, ...levels), 5);
  const x = (i: number) => left + (i / (COMPARE_DAYS - 1)) * (W - left - 6);
  const y = (v: number) => base - ((v - ticks[0]!) / (ticks.at(-1)! - ticks[0]!)) * (base - top);
  const pts = (d: Day[]): XY[] => d.map((q, i) => [x(i), q.level === null ? null : y(q.level)]);
  return (
    <section className="panel" aria-labelledby="cmp-h">
      <h2 id="cmp-h">Lake level against other years</h2>
      <p className="lede">Measured level in metres, June to December.</p>
      <ul className="key"><li className="k-in">{year}</li>{years.length > 1 ? <li className="k-other">Every other year since {years.at(-1)}</li> : null}</ul>
      <div ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ height: H }} className="chart" role="img" aria-label={`Lake level in ${year} drawn over all other years on record.`}>
          <YGrid ticks={ticks} y={y} left={left} right={W} />
          {rows.filter((r) => r.y !== year).map((r) => <Line key={r.y} pts={pts(r.d)} className="text-other" width={1.3} />)}
          <line x1={left} x2={W} y1={y(frl)} y2={y(frl)} className="full-line" />
          <text x={left + 4} y={y(frl) - 7} className="chart-title halo">Full, {num(frl, DECIMALS.level)} m</text>
          <Line pts={pts(rows.find((r) => r.y === year)?.d ?? [])} className="text-inflow" width={3.2} />
          {MONTH_TICKS.map((t) => <text key={t.label} x={x(t.index)} y={H - 6} className="axis-text">{t.label}</text>)}
        </svg>
      </div>
    </section>
  );
}

const Cell = ({ v, digits = 0 }: { v: DayValue | null; digits?: number }) => <td>{num(v?.value, digits)}<small>{v ? formatDayTick(v.day) : ""}</small></td>;

function YearTable({ stats, year, onYear }: { stats: YearStats[]; year: number; onYear: (y: number) => void }) {
  return (
    <section className="panel" aria-labelledby="yt-h">
      <h2 id="yt-h">Year by year</h2>
      <p className="lede">June to October, measured by CWC.</p>
      <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="yt-h">
        <table className="data">
          <thead><tr><th scope="col">Year</th><th scope="col">Highest inflow, m³/s</th><th scope="col">Highest release, m³/s</th><th scope="col">Highest level, m</th><th scope="col">Days read, in / out</th></tr></thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.year} className={s.year === year ? "picked" : undefined}>
                <th scope="row"><button type="button" aria-pressed={s.year === year} onClick={() => onYear(s.year)}>{s.year}</button></th>
                <Cell v={s.peakInflow} /><Cell v={s.peakRelease} /><Cell v={s.peakLevel} digits={DECIMALS.level} />
                <td className="whitespace-nowrap">{s.inflowDays || MISSING} / {s.releaseDays || MISSING}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">Out of {MONSOON_DAYS} days. A year with few readings may have missed its true peak.</p>
    </section>
  );
}

/** Heatmap, one monsoon, its figures and the comparison, all following one picked year (kept in the URL). */
export function YearExplorer({ series, stats, initialYear, frl }: { series: Series; stats: YearStats[]; initialYear: number; frl: number }) {
  const [year, setYear] = useState(initialYear);
  const days = useMemo(() => unpack(series), [series]);
  const years = useMemo(() => stats.map((s) => s.year), [stats]);
  const pick = (y: number) => {
    setYear(y);
    const url = new URL(window.location.href);
    if (y === years[0]) url.searchParams.delete("year");
    else url.searchParams.set("year", String(y));
    window.history.replaceState(null, "", url.toString());
  };
  const picked = stats.find((s) => s.year === year) ?? stats[0]!;
  return (
    <>
      <Heatmap days={days} years={years} year={picked.year} onYear={pick} />
      <div className="two"><Season days={days} year={picked.year} years={years} onYear={pick} /><Facts s={picked} frl={frl} /></div>
      <div className="two"><Compare days={days} years={years} year={picked.year} frl={frl} /><YearTable stats={stats} year={picked.year} onYear={pick} /></div>
    </>
  );
}
