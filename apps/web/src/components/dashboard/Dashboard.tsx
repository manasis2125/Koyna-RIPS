import { Explorer } from "@/components/dashboard/Explorer";
import { ForecastPanel, heldLevel, noReleaseLevel, usableForecast } from "@/components/dashboard/ForecastPanel";
import { NowPanel } from "@/components/dashboard/NowPanel";
import { Roll } from "@/components/dashboard/Roll";
import { EvaporationPanel, RainPanel } from "@/components/dashboard/WeatherPanels";
import { YearExplorer } from "@/components/dashboard/YearExplorer";
import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import map from "@/data/map.json";
import type { ApiResult, DailyRow, EvaporationRow, RainRow } from "@/lib/api";
import { buildDashboard, headline, parseYear, SENT_DAYS, unpack, type DashboardData, type Day } from "@/lib/dashboard";
import { rangeText, type ForecastResult, type ForecastRow } from "@/lib/forecast";
import { DECIMALS, daysBetween, formatDay, formatDayTick, formatWeekday, istToday, num, storageText } from "@/lib/format";
import { levelFreshness } from "@/lib/freshness";
import { getCurve, getLake, getOfficialEac, getReference, type KoynaReference } from "@/lib/koyna";
import { seasonStart, type Latest } from "@/lib/overview";
import { forecastFrames, type Frame } from "@/lib/rain";
import { CATCHMENT_KM2, flooded, HAND, type Ahead, type Now, type RunInput } from "@/lib/runs";
import { DISCLAIMER_TEXT, DISCLAIMER_URL, LEVEL_TIME, STEEPER, TABLE_STAGE_M } from "@/lib/site";
import Link from "next/link";
import type { ReactNode } from "react";

export interface SiteProps {
  daily: ApiResult<DailyRow[]>; forecast: ForecastResult; rain: ApiResult<RainRow[]>; evaporation: ApiResult<EvaporationRow[]>; year?: string | string[]; now: Date;
}

function inflowNote(l: Latest): string {
  if (l.inflowMeasured !== null) return "Daily mean";
  const why = l.inflowReportedZero ? "CWC did not compute one" : "CWC sent none";
  if (l.inflowDerived === null) return `${why}, and we could not derive one`;
  return l.inflowDerived < 0 ? `${why}. Below zero means gauge noise or water that left unrecorded` : `${why}; this is our water balance`;
}

const SENT: { label: string; pick: (d: Day) => number | null }[] = [
  { label: "Level", pick: (d) => d.level }, { label: "Release", pick: (d) => d.release },
  { label: "CWC inflow", pick: (d) => d.inflow }, { label: "Our inflow", pick: (d) => d.derived },
];

function Sent({ data }: { data: DashboardData }) {
  const days = unpack(data.series).slice(-SENT_DAYS);
  return (
    <section className="panel" aria-labelledby="sent-h">
      <h2 id="sent-h">What we received in the last {days.length} days</h2>
      <p className="lede">Filled means there is a figure for that day. The last box is today.</p>
      <dl className="sent">
        {SENT.map((s) => {
          const got = days.filter((d) => s.pick(d) !== null).length;
          return (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd><span className="boxes" aria-hidden>{days.map((d) => <i key={d.day} title={formatDay(d.day)} className={s.pick(d) === null ? "none" : undefined} />)}</span><span>{got} of {days.length}</span></dd>
            </div>
          );
        })}
      </dl>
      {data.typos.length > 0 ? (
        <p className="note">Left off the charts as likely typing errors in the CWC record: {data.typos.map((t) => `${num(t.value, DECIMALS.level)} m on ${formatDay(t.day)}`).join("; ")}. They stay in the downloadable data.</p>
      ) : null}
      <p className="note"><a href="/data.csv?range=all">Download every reading (CSV)</a></p>
    </section>
  );
}

interface Site {
  props: SiteProps; today: string; rows: ForecastRow[]; frames: Frame[]; input: RunInput | null;
  data: DashboardData | null; latest: Latest | null; reference: KoynaReference | null; current: boolean;
  /** Why there is no reservoir data, when there is none. */
  problem: { title: string; text: string } | null;
}

/** Everything the pages share, worked out once from the API results. The calls fail separately. */
function prepare(props: SiteProps): Site {
  const { daily, forecast, rain, evaporation, now } = props;
  const today = istToday(now), rows = usableForecast(forecast, now), lake = getLake();
  const frames = rows.length > 0 && forecast.ok ? forecastFrames(forecast.data) : [];
  const reference = getReference(), curve = getCurve(), eac = getOfficialEac();
  const data = daily.ok && reference && curve && eac ? buildDashboard(daily.data, reference, curve, eac, today) : null;
  const latest = data?.latest ?? null;
  const problem = !daily.ok
    ? { title: "We can’t show the reservoir right now", text: `Data unavailable: ${daily.error}. This page shows no current figures rather than old ones. Reload in a few minutes.` }
    : !data ? { title: "We can’t show the reservoir right now", text: "The dam reference files are missing on our server." }
      : !latest ? { title: "No reservoir data yet", text: "CWC readings have not reached us." } : null;
  const read = rain.ok ? rain.data.filter((r) => r.rain_mm !== null) : [], lost = evaporation.ok ? evaporation.data.filter((r) => r.evaporation_mcm !== null).at(-1) : undefined;
  const state: Now | null = latest && {
    day: latest.day, level: latest.levelM, change: latest.levelChangeM, below: latest.belowFrlM, pct: latest.pctLive,
    inflow: latest.inflowMeasured ?? latest.inflowDerived, inflowKind: latest.inflowMeasured !== null ? "measured" : "derived", inflowNote: inflowNote(latest),
    release: latest.outflow, releaseNote: latest.outflow === null ? "Not reported by CWC for this day" : "Water sent west to the powerhouses is not counted",
    rain: read.length ? { day: read.at(-1)!.day, value: read.at(-1)!.rain_mm! } : null,
    season: read.length ? { total: read.reduce((s, r) => s + r.rain_mm!, 0), since: seasonStart(today) } : null,
    evaporation: lost ? { day: lost.day, mcm: lost.evaporation_mcm! } : null,
  };
  const ahead: Ahead[] = rows.map((r) => ({
    day: r.day, inflow: r.inflow, inflowRange: r.inflowRange, rain: r.rain, rainRange: r.rainRange, evaporation: r.evaporation,
    held: heldLevel(r), none: noReleaseLevel(r), mm: frames.find((f) => f.day === r.day)?.mm ?? null,
  }));
  const release = forecast.ok && forecast.data ? forecast.data.run.current_release_cumecs ?? null : null;
  return {
    props, today, rows, frames, data, latest, reference, problem, current: !!latest && levelFreshness(latest.day, now).state === "green",
    input: lake && { lake, now: state, ahead, release, series: data?.series ?? null, gauge: rain.ok ? rain.data.map((r) => ({ day: r.day, value: r.rain_mm })) : [] },
  };
}

function Trouble({ site }: { site: Site }) {
  const { problem, latest, current, today } = site;
  if (problem) return <div className="notice" role="status"><strong>{problem.title}.</strong> {problem.text} You can read the level straight from <a href={DISCLAIMER_URL} rel="noopener noreferrer">CWC</a>.</div>;
  if (!latest || current) return null;
  const age = daysBetween(latest.day, today);
  return <div className="notice" role="status"><strong>CWC has sent no new level since {formatDay(latest.day)}.</strong> The figures below are {age === 1 ? "a day" : `${age} days`} old; we do not know today’s level.</div>;
}

function Next({ href, children }: { href: string; children: ReactNode }) {
  return <p className="next"><Link href={href}>{children}</Link></p>;
}
function Chapter({ title, children }: { title: string; children: ReactNode }) {
  return <header className="chapter"><h1>{title}</h1><p className="lede">{children}</p></header>;
}

/** The opening page: the map with the figures that matter, the next days, and the way into the rest. */
export function HomeView(props: SiteProps) {
  const site = prepare(props), { latest: l, rows, input, data } = site;
  const last = rows.at(-1), ahead = last ? heldLevel(last) ?? noReleaseLevel(last) : null;
  const chapters = [
    { href: "/rain", title: "Rain falls", value: input?.now?.season ? `${num(input.now.season.total)} mm` : null, text: "at the dam since June. See it day by day over every sub-basin." },
    { href: "/rivers", title: "Rivers carry it", value: `${num(HAND.meta.stream_km)} km`, text: "of streams above the lake. Raise them and see which land goes under." },
    { href: "/lake", title: "The lake holds it", value: l?.storageMcm ? `${num(l.storageMcm)} million m³` : null, text: "in live storage. Fill the lake and walk around the dam." },
    { href: "/forecast", title: "The model looks ahead", value: ahead === null ? null : `${num(ahead, DECIMALS.level)} m`, text: last ? `the level we expect on ${formatDayTick(last.day)}. Inflow, rain and their range.` : "Inflow, rain and level for the next days." },
    { href: "/years", title: "The record remembers", value: data?.years.length ? `${data.years.length} monsoons` : null, text: "side by side, with every reading CWC has published." },
  ];
  return (
    <>
      <Trouble site={site} />
      {input ? (
        <Explorer hero input={input} runs={["now", "forecast", "monsoon", "fill", "streams"]} first="now">
          <h1>{l ? headline(l, site.current) : "Koyna Dam and its catchment"}</h1>
          {l ? <p className="hero-line">{storageText(l.storageMcm)} in live storage. CWC reading of {formatDay(l.day)}, {LEVEL_TIME}.</p> : null}
        </Explorer>
      ) : null}
      {rows.length ? (
        <section className="ahead" aria-labelledby="ahead-h">
          <div className="ahead-head"><h2 id="ahead-h">The next {rows.length} days</h2><ProvenanceMark kind="forecast" text="Forecast by our model" /></div>
          <ol>
            {rows.map((r) => (
              <li key={r.day}>
                <h3>{formatWeekday(r.day)}</h3>
                <p className="big"><Roll text={num(r.inflow, DECIMALS.flow)} /> <span>m³/s coming in</span></p>
                <p>{rangeText(r.inflowRange, DECIMALS.flow) || "no range"}</p>
                <p><b>{num(r.rain, DECIMALS.rain)} mm</b> rain, catchment mean</p>
                <p><b>{num(heldLevel(r) ?? noReleaseLevel(r), DECIMALS.level)} m</b> lake level{heldLevel(r) === null ? ", no release" : ""}</p>
              </li>
            ))}
          </ol>
          <p className="note"><strong>{DISCLAIMER_TEXT}</strong> Levels assume the last release continues. <Link href="/forecast">How the forecast is made and what it leaves out</Link></p>
        </section>
      ) : <ForecastPanel forecast={props.forecast} now={props.now} />}
      <section className="story" aria-labelledby="story-h">
        <h2 id="story-h">Follow the water</h2>
        <ol>{chapters.map((c) => <li key={c.href}><Link href={c.href}><h3>{c.title}</h3>{c.value ? <b>{c.value}</b> : null}<span>{c.text}</span></Link></li>)}</ol>
      </section>
    </>
  );
}

export function RainView(props: SiteProps) {
  const site = prepare(props), { input, rows, today, frames } = site;
  return (
    <>
      <Chapter title="Rain falls">Nearly all of it comes between June and October, and far more on the western crest than behind it. One gauge, at the dam, is public; the rest of the picture comes from a weather model.</Chapter>
      <Trouble site={site} />
      {input ? <Explorer input={input} runs={["monsoon", "forecast"]} first={frames.length ? "forecast" : "monsoon"} title="Rain over the catchment" text="Press a run. Colour and streaks show the rain of each day; tap a name for its rain gauge view." /> : null}
      <RainPanel rain={props.rain} rows={rows} today={today} />
      {frames.length ? (
        <section className="panel" aria-labelledby="by-h">
          <h2 id="by-h">Forecast rain by sub-basin</h2>
          <p className="lede"><ProvenanceMark kind="forecast" text="Forecast, mm in a day" /></p>
          <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="by-h">
            <table className="data">
              <thead><tr><th scope="col">Sub-basin</th>{frames.map((f) => <th key={f.day} scope="col">{formatDayTick(f.day)}</th>)}</tr></thead>
              <tbody>{map.units.map((u) => <tr key={u.code}><th scope="row">{u.name}</th>{frames.map((f) => <td key={f.day}>{num(f.mm[u.code], DECIMALS.rain)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </section>
      ) : null}
      <Next href="/rivers">Next: the rivers carry it</Next>
    </>
  );
}

export function RiversView(props: SiteProps) {
  const site = prepare(props), { input } = site;
  return (
    <>
      <Chapter title="Rivers carry it">{num(HAND.meta.reaches)} stream reaches in {map.units.length} sub-basins drain {num(CATCHMENT_KM2)} km² of hills into one lake. Each sub-basin has the name of a fort, hill, river or village in it.</Chapter>
      <Trouble site={site} />
      {input ? (
        <Explorer input={input} runs={["streams", "now"]} first="now" layers title="Streams, sub-basins and low land" text="Press “Raise the streams” to see which land lies low enough to flood. Tap a name to fly there.">
          <details className="more" id="map-notes">
            <summary>How this map is made</summary>
            <div className="note">
              <p>The outlet is the dam wall itself. Every cell of the Copernicus terrain model drains to its lowest neighbour, and the cells that end at the wall form the catchment: {num(HAND.meta.catchment_km2)} km², against {num(HAND.meta.official_km2)} km² in the official record. Streams start where one square kilometre drains.</p>
              <p>Raising the streams uses HAND, the height of the land above the stream it drains to. All streams rise by the same amount, below the dam too. It is a what-if picture, not a forecast: real floods rise by different amounts in each stream, and the terrain model counts trees and roofs as ground.</p>
              <p>Heights are drawn {num(STEEPER, DECIMALS.rain)} times steeper than they are, and at true scale beside the dam. Moving lines show which way rivers run, not how fast. The dam is drawn from its published sizes; the slope of its face and the place of its gates are approximate, and the gates are always drawn shut because no gate record is public.</p>
              <p>The sub-basins have no official names. Kas and Khirkinde are the nearest named places.</p>
            </div>
          </details>
        </Explorer>
      ) : null}
      <section className="panel" aria-labelledby="units-h">
        <h2 id="units-h">The {map.units.length} sub-basins</h2>
        <p className="lede">Derived from terrain, soil and land cover. A higher curve number means more of the rain runs off quickly.</p>
        <div className="scroll-x" tabIndex={0} role="region" aria-labelledby="units-h">
          <table className="data">
            <thead><tr><th scope="col">Sub-basin</th><th scope="col">Area, km²</th><th scope="col">Mean height, m</th><th scope="col">Slope</th><th scope="col">Curve number</th><th scope="col">Under a full lake, km²</th><th scope="col">Floods if streams rise {TABLE_STAGE_M} m, km²</th></tr></thead>
            <tbody>{map.units.map((u) => <tr key={u.code}><th scope="row">{u.name}</th><td>{num(u.areaKm2, 1)}</td><td>{num(u.elevM)}</td><td>{num(u.slopeDeg, 1)}°</td><td>{num(u.cn, 1)}</td><td>{num(u.lakeKm2, 1)}</td><td>{num(flooded(u.code, TABLE_STAGE_M), DECIMALS.level)}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="note">Download: <a href="/data/koyna-subbasins.geojson">outlines</a>, <a href="/data/koyna-rivers.geojson">rivers</a>, <a href="/files/koyna_stream_flooding.csv">flooding by stage</a>.</p>
      </section>
      <Next href="/lake">Next: the lake holds it</Next>
    </>
  );
}

export function LakeView(props: SiteProps) {
  const site = prepare(props), { input, rows, today } = site;
  return (
    <>
      <Chapter title="The lake holds it">Shivsagar stores the monsoon for the rest of the year. The wider it gets, the more water each metre takes, so the level climbs slower as the lake fills.</Chapter>
      <Trouble site={site} />
      {input ? <Explorer input={input} runs={["fill"]} first="fill" panel title="Fill the lake" text="Each step adds the same amount of water. The level and the spread follow from the storage curve. Tap the dam for its level staff and rain gauge." /> : null}
      <EvaporationPanel evaporation={props.evaporation} rows={rows} today={today} />
      <Next href="/forecast">Next: the model looks ahead</Next>
    </>
  );
}

export function ForecastView(props: SiteProps) {
  const site = prepare(props), { input, rows, data, latest, today } = site;
  return (
    <>
      <Chapter title="The model looks ahead">Each day a weather forecast goes through a model of these hills. Out comes the inflow, and from it the level the lake would reach.</Chapter>
      <Trouble site={site} />
      <div className="two">
        {data && latest ? <NowPanel series={data.series} seasonStart={seasonStart(today)} forecast={rows.map((r) => ({ day: r.day, inflow: r.inflow, range: r.inflowRange, held: heldLevel(r), none: noReleaseLevel(r) }))} /> : null}
        <ForecastPanel forecast={props.forecast} now={props.now} />
      </div>
      {input && rows.length ? <Explorer input={input} runs={["forecast"]} first="forecast" title="The forecast on the map" text="Press the run to move through the days." /> : null}
      <Next href="/years">Next: the record remembers</Next>
    </>
  );
}

export function YearsView(props: SiteProps) {
  const site = prepare(props), { data, reference, input } = site, { daily, year } = props;
  const first = data?.latest && data.years[0] ? parseYear(year, data.years.map((y) => y.year)) : null;
  return (
    <>
      <Chapter title="The record remembers">Every monsoon in the daily readings of the Central Water Commission. Pick a year to see how it filled the lake.</Chapter>
      <Trouble site={site} />
      {data && reference && first !== null ? <YearExplorer series={data.series} stats={data.years} initialYear={first} frl={reference.levels.frl} /> : null}
      {input ? <Explorer input={input} runs={["monsoon"]} first="monsoon" title="The last monsoon on the map" text="One step is one day, from June to October." /> : null}
      {data?.latest ? <Sent data={data} /> : null}
      {daily.ok ? <p className="note">{daily.meta.note} Water balance {daily.meta.method_version}.</p> : null}
      <Next href="/about">How all of this is worked out</Next>
    </>
  );
}
