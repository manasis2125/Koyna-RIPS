"use client";

import { Button } from "@/components/ui/button";
import { startForecast, startIngest, type ChangeState } from "@/lib/admin/actions";
import { formatClock, LIVE_MS, LIVE_TIMES, LOG_SOURCES } from "@/lib/admin/copy";
import type { LogLine } from "@/lib/admin/types";
import { cn } from "@/lib/cn";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

/** Reloads the figures while the tab is visible. It stops by itself after a while, so a forgotten tab does not keep the database awake. */
export function LiveToggle() {
  const router = useRouter();
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!on) return;
    let left: number = LIVE_TIMES;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      if (--left <= 0) setOn(false);
    }, LIVE_MS);
    return () => clearInterval(t);
  }, [on, router]);
  return (
    <button type="button" aria-pressed={on} onClick={() => setOn(!on)} className="inline-flex h-8 items-center gap-2 rounded-full border bg-card px-3 text-xs font-medium">
      <span className={cn("size-2 rounded-full", on ? "animate-pulse bg-ok motion-reduce:animate-none" : "bg-muted-foreground")} aria-hidden />
      {on ? "Live" : "Paused"}
    </button>
  );
}

function Result({ state }: { state: ChangeState | null }) {
  return state ? <p role="status" className={cn("text-xs", state.ok ? "text-ok" : "text-destructive")}>{state.message}</p> : null;
}

export function RunButtons({ ingest, forecast }: { ingest: boolean; forecast: boolean }) {
  const [i, runIngest, iBusy] = useActionState(startIngest, null);
  const [f, runForecast, fBusy] = useActionState(startForecast, null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <form action={runIngest}><Button type="submit" size="sm" disabled={!ingest || iBusy}>{iBusy ? "Starting…" : "Run CWC ingest"}</Button></form>
        <form action={runForecast} className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={!forecast || fBusy}>{fBusy ? "Starting…" : "Run forecast"}</Button>
          <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="force" disabled={!forecast} /> Run again even if today’s run is done</label>
        </form>
      </div>
      {ingest ? null : <p className="text-xs text-muted-foreground">Run CWC ingest is not connected here.</p>}
      {forecast ? null : <p className="text-xs text-muted-foreground">Run forecast is not connected: the GitHub token is not set.</p>}
      <Result state={i} /><Result state={f} />
    </div>
  );
}

const LEVEL_CLASS: Record<LogLine["level"], string> = { info: "text-[#e4eeec]", warn: "text-[#f4c430]", error: "text-[#ff8a75]" };

/** The system's own records as one timeline. It is a view of the log, not a shell. */
export function LogTerminal({ lines }: { lines: LogLine[] }) {
  const [source, setSource] = useState("all");
  const [problems, setProblems] = useState(false);
  const shown = lines.filter((l) => (source === "all" || l.source === source) && (!problems || l.level !== "info"));
  return (
    <div className="overflow-hidden rounded-2xl bg-[#0c1817] text-[#e4eeec]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[#2b403d] px-3 py-2 text-xs" role="group" aria-label="Show">
        {LOG_SOURCES.map((s) => (
          <button key={s} type="button" aria-pressed={source === s} onClick={() => setSource(s)} className={cn("rounded-full px-2.5 py-1 capitalize", source === s ? "bg-[#f4c430] text-[#0c1817]" : "hover:bg-[#1d312f]")}>{s}</button>
        ))}
        <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={problems} onChange={(e) => setProblems(e.target.checked)} /> Problems only</label>
      </div>
      <ol className="h-80 overflow-y-auto px-3 py-2 font-mono text-xs leading-6" aria-label="System log, newest first" tabIndex={0}>
        {shown.length === 0 ? <li>Nothing recorded.</li> : shown.map((l, i) => (
          <li key={i} className="flex gap-3">
            <time className="shrink-0 text-[#9db3b0]" dateTime={l.at}>{formatClock(l.at)}</time>
            <span className="w-16 shrink-0 text-[#7fc4dd]">{l.source}</span>
            <span className={cn("min-w-0 break-words", LEVEL_CLASS[l.level])}>{l.message}{l.detail ? <span className="text-[#9db3b0]"> {l.detail}</span> : null}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
