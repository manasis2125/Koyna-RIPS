import { ProvenanceMark } from "@/components/data/ProvenanceMark";
import { CWC_CODES, LIMITS } from "@/lib/docs";
import { FILES, LAYER_FILES } from "@/lib/files";
import { CREDITS, FINDINGS, METHOD, STORY, WORK } from "@/lib/project";
import { PROVENANCE, type Provenance } from "@/lib/provenance";
import { CITATION, DISCLAIMER_TEXT, DISCLAIMER_URL, SITE, STATION_LINE } from "@/lib/site";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "The project", description: "What Koyna RIFS is, how each number is worked out, what has been done, and the data to download.", alternates: { canonical: "/about" } };

const PARTS = [
  { id: "method", label: "Method" }, { id: "results", label: "Results" }, { id: "work", label: "Work done" },
  { id: "data", label: "Data" }, { id: "limits", label: "Limits" }, { id: "labels", label: "Labels and sources" },
];

export default function ProjectPage() {
  const files = [...FILES.map((f) => ({ ...f, href: `/files/${f.name}` })), ...LAYER_FILES];
  return (
    <div className="project">
      <div className="intro">
        <div>
          <h1>Following the water at Koyna</h1>
          {STORY.map((s) => <p key={s} className="lede">{s}</p>)}
        </div>
        <nav aria-label="On this page" className="toc">
          {PARTS.map((p) => <a key={p.id} href={`#${p.id}`}>{p.label}</a>)}
        </nav>
      </div>

      <section className="panel" id="method" aria-labelledby="method-h">
        <h2 id="method-h">How a number is made</h2>
        <p className="lede">From the reading at the dam to the forecast, in the order the work is done.</p>
        <ol className="steps">
          {METHOD.map((m) => (
            <li key={m.title}>
              <h3>{m.title}</h3>
              <p>{m.text}</p>
              {m.formula ? <p className="formula">{m.formula}</p> : null}
              {m.result ? <p className="result">{m.result}</p> : null}
            </li>
          ))}
        </ol>
      </section>

      <section className="panel" id="results" aria-labelledby="results-h">
        <h2 id="results-h">What we found</h2>
        <p className="lede">NSE and KGE compare two series; a perfect match scores 1.</p>
        <dl className="facts findings">
          {FINDINGS.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}<small>{f.text}</small></dd></div>)}
        </dl>
        <p className="note">Each study has its question, data, method and result written down in the <a href={`${SITE.repoUrl}/tree/main/studies`} rel="noopener noreferrer">project repository</a>.</p>
      </section>

      <section className="panel" id="work" aria-labelledby="work-h">
        <h2 id="work-h">Work done</h2>
        <div className="scroll-x">
          <table className="data words">
            <thead><tr><th>Part</th><th>What it covers</th><th>State</th></tr></thead>
            <tbody>{WORK.map((w) => <tr key={w.part}><th scope="row">{w.part}</th><td>{w.what}</td><td>{w.state}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section className="panel" id="data" aria-labelledby="data-h">
        <h2 id="data-h">Data you can use</h2>
        <p className="lede">The tables and map layers worked out in this project. For live values use the <Link href="/api">API</Link>.</p>
        <ul className="files">
          {files.map((f) => (
            <li key={f.href}>
              <a href={f.href} download>{f.title}</a>
              {f.kind === "reference" ? <span className="mark mark-reference">reference</span> : <ProvenanceMark kind={f.kind} />}
              <span>{f.text}</span>
            </li>
          ))}
        </ul>
        <p className="note">Cite as: {CITATION} {CREDITS}</p>
      </section>

      <section className="panel" id="limits" aria-labelledby="limits-h">
        <h2 id="limits-h">What it cannot tell you</h2>
        <ul className="limits">{LIMITS.map((l) => <li key={l.title}><h3>{l.title}</h3><p>{l.text}</p></li>)}</ul>
        <p className="note"><strong>{DISCLAIMER_TEXT}</strong> <a href={DISCLAIMER_URL} rel="noopener noreferrer">CWC Flood Forecasting System</a></p>
      </section>

      <section className="panel" id="labels" aria-labelledby="labels-h">
        <h2 id="labels-h">Labels and sources</h2>
        <dl className="limits">
          {(Object.keys(PROVENANCE) as Provenance[]).map((k) => <div key={k}><dt><ProvenanceMark kind={k} /></dt><dd>{PROVENANCE[k].description}</dd></div>)}
          <div><dt><span className="mark mark-reference">reference</span></dt><dd>A published size or table that does not change from day to day.</dd></div>
        </dl>
        <h3 className="sub">{STATION_LINE}</h3>
        <div className="scroll-x">
          <table className="data words">
            <thead><tr><th>Code</th><th>What it is</th><th>Note</th></tr></thead>
            <tbody>{CWC_CODES.map((c) => <tr key={c.code}><th scope="row"><code>{c.code}</code></th><td>{c.field}</td><td>{c.note}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
