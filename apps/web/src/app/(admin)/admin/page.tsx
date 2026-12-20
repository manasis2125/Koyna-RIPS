import { HoursChart, NeedleDial, RingDial, ShareDial } from "@/components/admin/dials";
import { LiveToggle, LogTerminal, RunButtons } from "@/components/admin/live";
import { DataTable, Legend, LoadError, PageTitle, Panel, RunStatus, StatDial } from "@/components/admin/parts";
import { adminGet } from "@/lib/admin/api";
import { bytes, FORECAST_SCHEDULE, jsonText, LAST_DAY, seconds, WEEK_HEADING } from "@/lib/admin/copy";
import { ageText, hoursSince, LIMITS, limitTone, pct, statusTone, stepSeconds, TONE_COLOR } from "@/lib/admin/tone";
import type { Cycle, LogLine, Me, RunStep, SystemState } from "@/lib/admin/types";
import { formatIst, MISSING, num } from "@/lib/format";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const newest = (cs: Cycle[]) => cs.map((c) => c.last_ok_at).filter((t): t is string => t !== null).sort().at(-1) ?? null;

function stepNote(s: RunStep): string {
  return s.error ?? (s.detail ? Object.entries(s.detail).map(([k, v]) => `${k.replaceAll("_", " ")} ${jsonText(v)}`).join(", ") : "");
}

export default async function SystemPage() {
  const me = await adminGet<Me>("/me");
  if (me.state === "error") return <LoadError error={me.error} />;
  const staff = me.data.role !== "official";
  const cycles = await adminGet<Cycle[]>("/cycles");
  if (cycles.state === "error") return <LoadError error={cycles.error} />;
  const [system, log] = await Promise.all([adminGet<SystemState>("/system"), staff ? adminGet<LogLine[]>("/log") : null]);
  if (system.state === "error") return <LoadError error={system.error} />;
  const now = system.meta.generated_at, { info, steps, hours, activity, actions } = system.data;
  const of = (kind: Cycle["kind"]) => cycles.data.filter((c) => c.kind === kind);
  const ingestAge = hoursSince(newest(of("ingest")), now), forecastAge = hoursSince(newest(of("forecast")), now);
  const requests = sum(hours.map((h) => h.requests)), errorPct = pct(sum(hours.map((h) => h.errors)), requests);
  const runs = sum(cycles.data.map((c) => c.runs_7d)), failed = sum(cycles.data.map((c) => c.failed_7d));
  const forecast = steps.filter((s) => s.process === "forecast"), ingest = steps.filter((s) => s.process === "ingest");
  const took = forecast.map((s) => stepSeconds(s.started_at, s.finished_at, now)), longest = Math.max(0, ...took);
  const meanMs = requests > 0 ? sum(hours.map((h) => (h.avg_ms ?? 0) * h.requests)) / requests : null;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle title="System">{FORECAST_SCHEDULE}</PageTitle>
        <div className="flex items-center gap-3 text-xs text-muted-foreground"><span>Read {formatIst(now)}</span><LiveToggle /></div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatDial label="Last good CWC ingest" value={ageText(ingestAge)} sub={`Overdue after ${LIMITS.ingestAge.bad} h`}><NeedleDial value={ingestAge} {...LIMITS.ingestAge} label="Age of the last good ingest" /></StatDial>
        <StatDial label="Last good forecast" value={ageText(forecastAge)} sub={`Overdue after ${LIMITS.forecastAge.bad} h`}><NeedleDial value={forecastAge} {...LIMITS.forecastAge} label="Age of the last good forecast" /></StatDial>
        <StatDial label="API errors" value={errorPct === null ? MISSING : `${num(errorPct, 1)}%`} sub={`${num(requests)} requests, ${LAST_DAY.toLowerCase()}`}><NeedleDial value={errorPct} {...LIMITS.errorPct} label="Share of API requests that failed" /></StatDial>
        <StatDial label="Database connections" value={info ? num(info.connections) : MISSING} sub={info ? `of ${num(info.max_connections)}, ${num(info.active)} working` : "Not read"}><NeedleDial value={info ? pct(info.connections, info.max_connections) : null} {...LIMITS.connectionPct} label="Share of database connections in use" /></StatDial>
      </div>

      <Panel title="Forecast run, step by step" sub="Rings show the newest run; the large dial counts every run of the last week." right={`${WEEK_HEADING}: ${num(runs)}, ${num(failed)} failed`}>
        <div className="grid items-center gap-6 lg:grid-cols-[17rem_1fr]">
          <div>
            <ShareDial value={pct(runs - failed, runs)} label="% good runs" {...LIMITS.successPct} />
            <Legend rows={cycles.data.map((c) => ({ name: c.kind === "ingest" ? "CWC ingest" : "Forecast", color: TONE_COLOR[statusTone(c.last_status)], value: <RunStatus status={c.last_status} stuck={c.stuck} /> }))} />
          </div>
          {forecast.length === 0 ? <p className="text-sm text-muted-foreground">No forecast steps on record yet. Runs made before step recording have none.</p> : (
            <div>
              <ol className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
                {forecast.map((s, i) => (
                  <li key={s.id} className="text-center">
                    <div className="mx-auto max-w-32"><RingDial value={took[i]!} max={longest || 1} text={seconds(took[i]!)} label={`${s.step}: ${s.status}, ${seconds(took[i]!)}`} tone={statusTone(s.status)} hint={stepNote(s) || s.status} /></div>
                    <p className="-mt-2 text-sm">{s.step}</p>
                    {s.status === "ok" ? null : <RunStatus status={s.status} />}
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs text-muted-foreground">A full ring is the slowest step of this run. Started {formatIst(forecast[0]!.started_at)}. Point at a ring for its result.</p>
            </div>
          )}
        </div>
      </Panel>

      {staff ? <Panel title="Controls" sub="Each start is written in the log with your email."><RunButtons {...actions} /></Panel> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Database" sub={info ? `Postgres ${info.version}, revision ${info.schema_revision ?? "unknown"}` : undefined} right={info ? bytes(info.size_bytes) : null}>
          {info ? (
            <div className="grid items-center gap-5 sm:grid-cols-2">
              <div className="mx-auto w-full max-w-48 text-center">
                <RingDial value={info.cache_hit_pct} max={LIMITS.connectionPct.max} text={info.cache_hit_pct === null ? undefined : `${num(info.cache_hit_pct, 1)}%`} label="Reads answered from memory" tone={limitTone(info.cache_hit_pct, LIMITS.cachePct.warn, LIMITS.cachePct.bad, "high")} />
                <p className="-mt-3 text-sm">Reads from memory</p>
              </div>
              <Legend rows={[{ name: "Commits", value: num(info.commits) }, { name: "Rollbacks", value: num(info.rollbacks) }, { name: "Deadlocks", value: num(info.deadlocks) }, { name: "Longest query now", value: seconds(info.longest_query_s) }, { name: "Up since", value: formatIst(info.started_at) }]} />
            </div>
          ) : <p className="text-sm text-muted-foreground">Not read.</p>}
        </Panel>
        <Panel title="API" sub={`Requests per hour, ${LAST_DAY.toLowerCase()}`} right={`${num(requests)} requests`}>
          <div className="grid items-center gap-5 sm:grid-cols-2">
            <div className="mx-auto w-full max-w-48"><NeedleDial value={meanMs} {...LIMITS.answerMs} label="Mean answer time" /></div>
            <Legend rows={[{ name: "Mean answer time", value: meanMs === null ? MISSING : `${num(meanMs)} ms` }, { name: "Requests", value: num(requests), color: "var(--data-inflow)" }, { name: "Errors", value: num(sum(hours.map((h) => h.errors))), color: "var(--destructive)" }]} />
          </div>
          <div className="mt-4"><HoursChart hours={hours} label="API requests per hour" /></div>
        </Panel>
        <Panel title="Last CWC ingest" sub="One step per CWC series" right={ingest[0] ? formatIst(ingest[0].started_at) : null}>
          <DataTable empty="No ingest steps on record yet." columns={[{ head: "Step" }, { head: "State" }, { head: "Took", right: true }, { head: "Result" }]}
            rows={ingest.map((s) => ({ key: String(s.id), cells: [s.step, <RunStatus key="s" status={s.status} />, seconds(stepSeconds(s.started_at, s.finished_at, now)), stepNote(s) || MISSING] }))} />
        </Panel>
        {staff ? <Panel title="Processes" sub="Database connections and the server’s own background work" right={`${num(activity.length)} now`}>
          <DataTable empty="No other process is visible." columns={[{ head: "Process" }, { head: "State" }, { head: "Waiting for" }, { head: "Since", right: true }]}
            rows={activity.map((a) => ({ key: String(a.pid), cells: [<span key="p"><code>{a.application || a.kind}</code>{a.role_name ? <span className="block text-xs text-muted-foreground">{a.role_name}</span> : null}</span>, a.state ?? "background", a.wait ?? MISSING, seconds(a.seconds)] }))} />
        </Panel> : null}
      </div>

      {log ? <section aria-labelledby="log-h" className="space-y-2">
        <h2 id="log-h" className="text-base font-semibold">System log</h2>
        {log.state === "error" ? <LoadError error={log.error} /> : <LogTerminal lines={log.data} />}
      </section> : null}
    </>
  );
}
