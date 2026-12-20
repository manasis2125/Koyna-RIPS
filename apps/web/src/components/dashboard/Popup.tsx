// no-literals: drawing sizes and stage steps
import { Instrument, LevelGauge, RainStaff, StaffCloseUp } from "@/components/dashboard/Staff";
import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import map from "@/data/map.json";
import { DECIMALS, formatDay, formatDayTick, num, signed } from "@/lib/format";
import { GAUGE_NOTE } from "@/lib/rain";
import { flooded, type Ahead, type Now, type Step } from "@/lib/runs";
import type { LakeModel } from "@/lib/lake";
import type { ReactNode } from "react";

function Shell({ wide, title, sub, onClose, children }: { wide?: boolean; title: string; sub: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside className={`popup${wide ? " wide" : ""}`} aria-label={title}>
      <button type="button" className="popup-x" aria-label="Close" onClick={onClose}>×</button>
      <h3>{title}</h3><p>{sub}</p>
      {children}
    </aside>
  );
}

/** The dam: its level board and its rain gauge, the only two instruments here whose readings are public. */
export function DamPopup({ lake, now, step, live, onClose }: { lake: LakeModel; now: Now | null; step: Step; live: boolean; onClose: () => void }) {
  const level = live ? now?.level ?? null : step.known ? step.levelM : null;
  const gauge = live ? now?.rain?.value ?? null : step.gauges.find((g) => g.key === "gauge")?.value ?? null;
  const change = step.gauges.find((g) => g.key === "change")?.value ?? null;
  const shown = step.gauges.filter((g) => ["inflow", "release", "change"].includes(g.key));
  return (
    <Shell wide title="Koyna Dam" sub={live && now ? `Readings of ${formatDay(now.day)}` : `${step.title}. ${step.text}`} onClose={onClose}>
      <div className="popup-staffs">
        <Instrument caption="Lake level" value={level === null ? "—" : `${num(level, DECIMALS.level)} m`}><LevelGauge level={level} lake={lake} /></Instrument>
        {level === null ? null : <Instrument caption="Staff, close up"><StaffCloseUp level={level} before={change === null ? null : level - change} /></Instrument>}
        {live || gauge !== null ? (
          <Instrument caption={`Rain gauge${live && now?.rain ? `, ${formatDayTick(now.rain.day)}` : ""}`} value={gauge === null ? "—" : `${num(gauge, DECIMALS.rain)} mm`}>
            <RainStaff mm={gauge} label={`Rain at the dam ${num(gauge, DECIMALS.rain)} millimetres`} note={GAUGE_NOTE} />
          </Instrument>
        ) : null}
      </div>
      <dl>{shown.map((g) => <div key={g.key}><dt>{g.label}</dt><dd>{g.signed ? signed(g.value, g.digits) : num(g.value, g.digits)} {g.unit}</dd></div>)}</dl>
      <p className="popup-note">Rain is the {GAUGE_NOTE}. Station 032-UKDPUNE of the Central Water Commission.</p>
    </Shell>
  );
}

export function UnitPopup({ code, lake, now, step, ahead, onClose }: { code: string; lake: LakeModel; now: Now | null; step: Step; ahead: Ahead[]; onClose: () => void }) {
  const u = map.units.find((x) => x.code === code)!;
  const days = ahead.filter((f) => f.mm).map((f) => ({ day: f.day, mm: f.mm![code] ?? null }));
  const mm = step.mm ? step.mm[code] ?? null : days[0]?.mm ?? null;
  const here = step.known ? step.levelM : null;
  const max = Math.max(1, ...days.map((d) => d.mm ?? 0));
  const replay = !!step.mm && step.text.startsWith("Replay");
  return (
    <Shell title={u.name} sub={`${num(u.areaKm2, 1)} km², mean height ${num(u.elevM)} m`} onClose={onClose}>
      <div className="popup-staffs">
        <Instrument value={mm === null ? "—" : `${num(mm, DECIMALS.rain)} mm`} caption={<>Rain, {step.mm ? step.title : days[0] ? formatDay(days[0].day) : "no figure"}<br /><ProvenanceMark kind={mm === null ? "missing" : replay ? "derived" : "forecast"} /></>}>
          <RainStaff mm={mm} label={`Rain over ${u.name} ${num(mm, DECIMALS.rain)} millimetres`} note="Weather model, not a gauge" />
        </Instrument>
        {u.lakeKm2 > 0 ? <Instrument value={here === null ? "—" : `${num(here, DECIMALS.level)} m`} caption="Lake level here"><LevelGauge level={here} lake={lake} /></Instrument> : null}
      </div>
      {days.length && !replay ? (
        <ul className="popup-days" aria-label="Rain forecast, mm">
          {days.map((d) => <li key={d.day}><i style={{ height: `${((d.mm ?? 0) / max) * 2.2}rem` }} /><b>{num(d.mm, DECIMALS.rain)}</b><span>{formatDayTick(d.day)}</span></li>)}
        </ul>
      ) : null}
      <dl>
        <div><dt>Slope</dt><dd>{num(u.slopeDeg, 1)}°</dd></div>
        <div><dt>Curve number</dt><dd>{num(u.cn, 1)}</dd></div>
        {step.handM > 0 ? <div><dt>Under water, streams {num(step.handM, DECIMALS.level)} m up</dt><dd>{num(flooded(code, step.handM), DECIMALS.level)} km²</dd></div> : null}
      </dl>
      <p className="popup-note">Rain is from the ECMWF weather model. No rain or river gauge in this sub-basin publishes readings, so the height of its streams today is not known.</p>
    </Shell>
  );
}
