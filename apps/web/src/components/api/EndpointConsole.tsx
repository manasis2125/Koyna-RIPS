"use client";

import { LANGUAGES, PREVIEW_LINES, sample, type Language, type Param } from "@/lib/openapi-client";
import { useCallback, useEffect, useState } from "react";

type Reply = { state: "idle" | "loading" } | { state: "failed"; text: string } | { state: "done"; status: number; ok: boolean; ms: number; lines: string[] };

/** Runs one documented request against the live API (through this site's server) and shows the answer as it came. */
export function EndpointConsole({ path, url, params, defaults, autoRun }: {
  path: string; url: string; params: Param[]; defaults: Record<string, string>; autoRun: boolean;
}) {
  const [values, setValues] = useState(defaults);
  const [reply, setReply] = useState<Reply>({ state: "idle" });
  const [lang, setLang] = useState<Language>(LANGUAGES[0]);
  const [copied, setCopied] = useState(false);
  const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString();
  const suffix = query ? `?${query}` : "";

  const run = useCallback(async () => {
    setReply({ state: "loading" });
    const t0 = performance.now();
    try {
      const r = await fetch(`/live${path}${suffix}`, { cache: "no-store" });
      const body = await r.text();
      let text = body;
      try { text = JSON.stringify(JSON.parse(body), null, "  "); } catch { /* not JSON: show it as it came */ }
      setReply({ state: "done", status: r.status, ok: r.ok, ms: Math.round(performance.now() - t0), lines: text.split("\n") });
    } catch {
      setReply({ state: "failed", text: "The request did not reach our server. Check your connection and run it again." });
    }
  }, [path, suffix]);

  // the first endpoint answers by itself once, so the page opens with a real response
  useEffect(() => { if (autoRun) void run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const code = sample(lang, url + suffix);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { setCopied(false); }
  };

  return (
    <div className="console">
      <div className="console-bar">
        {params.map((p) => (
          <label key={p.name}>{p.name} <input type="date" value={values[p.name] ?? ""} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })} /></label>
        ))}
        <button type="button" className="play" onClick={run} disabled={reply.state === "loading"}>{reply.state === "loading" ? "Running" : "Run"}</button>
        <span role="status">
          {reply.state === "done" ? <><b className={reply.ok ? "good" : "bad"}>{reply.status}</b> in {reply.ms} ms</> : null}
        </span>
      </div>
      {reply.state === "done" ? (
        <>
          <pre className="reply" tabIndex={0} aria-label="Response">{reply.lines.slice(0, PREVIEW_LINES).join("\n")}</pre>
          {reply.lines.length > PREVIEW_LINES ? <p className="note">First {PREVIEW_LINES} of {reply.lines.length} lines. <a href={url + suffix}>Open the full response</a></p> : null}
        </>
      ) : reply.state === "failed" ? <p className="note" role="alert">{reply.text}</p>
        : <pre className="reply empty">{reply.state === "loading" ? "Waiting for the API" : "Run the request to see the live response here."}</pre>}
      <div className="console-bar">
        <div className="pick" role="group" aria-label="Code example">
          {LANGUAGES.map((l) => <button key={l} type="button" aria-pressed={l === lang} onClick={() => { setLang(l); setCopied(false); }}>{l}</button>)}
        </div>
        <button type="button" className="copy" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
      </div>
      <pre className="sample" tabIndex={0} aria-label={`${lang} example`}>{code}</pre>
    </div>
  );
}
