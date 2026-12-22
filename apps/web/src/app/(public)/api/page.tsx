import { EndpointConsole } from "@/components/api/EndpointConsole";
import { API_DESCRIPTION } from "@/lib/docs";
import { addDays, istToday } from "@/lib/format";
import { apiUrl, ENDPOINTS, EXAMPLE_DAYS, OPEN_FIELDS, OTHER_ENDPOINTS, spec, type Field } from "@/lib/openapi";
import { CWC_DAY_NOTE, SITE } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Data and API", description: API_DESCRIPTION, alternates: { canonical: "/api" } };

function Fields({ fields }: { fields: Field[] }) {
  return (
    <dl className="fields">
      {fields.map((f, i) => (
        <div key={i} data-depth={f.depth}>
          <dt><code>{f.name}</code> <span>{f.type}</span></dt>
          <dd>{f.text}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ApiPage() {
  const today = istToday(new Date());
  const example = { from: addDays(today, 1 - EXAMPLE_DAYS), to: today };
  return (
    <>
      <div className="intro">
        <div>
          <h1>Use our data</h1>
          <p className="lede">Everything on this site is also free JSON. No key, no sign-up. The answers below come from the live service when you press Run.</p>
        </div>
        <dl className="facts">
          <div><dt>Base address</dt><dd className="url"><code>{apiUrl("")}</code></dd></div>
          <div><dt>Machine-readable description</dt><dd className="url"><a href="/openapi.json">OpenAPI {spec.openapi} file</a></dd></div>
        </dl>
      </div>
      <section className="panel" aria-labelledby="how-h">
        <h2 id="how-h">Before you start</h2>
        <ul className="rules">
          <li>Each answer has <code>data</code> and <code>meta</code>. <code>meta.labels</code> says for every field if it is measured, derived, forecast or reference.</li>
          <li><code>null</code> means missing. We never fill gaps, and you should not read them as zero.</li>
          <li>{CWC_DAY_NOTE}</li>
          <li>CWC updates once a day and answers are cached for a few minutes, so a few requests a day are enough.</li>
          <li>The forecast is not an official warning.</li>
        </ul>
        <nav className="jump" aria-label="Endpoints">
          {ENDPOINTS.map((e) => <a key={e.id} href={`#${e.id}`}><code>{e.path}</code></a>)}
        </nav>
      </section>
      {ENDPOINTS.map((e, i) => (
        <section key={e.id} id={e.id} className="panel endpoint" aria-labelledby={`${e.id}-h`}>
          <div>
            <h2 id={`${e.id}-h`}>{e.title}</h2>
            <p className="path"><b>GET</b> <code>{e.path}</code></p>
            <p className="lede">{e.text}</p>
            {e.params.length > 0 ? (
              <dl className="fields">
                {e.params.map((p) => <div key={p.name}><dt><code>{p.name}</code> <span>optional</span></dt><dd>{p.text}</dd></div>)}
              </dl>
            ) : null}
            <details className="more" open={e.fields.length <= OPEN_FIELDS}>
              <summary>Fields in <code>data</code> ({e.fields.length})</summary>
              <div><Fields fields={e.fields} /></div>
            </details>
          </div>
          <EndpointConsole path={e.path} url={apiUrl(e.path)} params={e.params} defaults={e.params.length > 0 ? example : {}} autoRun={i === 0} />
        </section>
      ))}
      <section className="panel" aria-labelledby="other-h">
        <h2 id="other-h">Also available</h2>
        <dl className="fields">
          {OTHER_ENDPOINTS.map((o) => <div key={o.path}><dt><a href={SITE.publicApiUrl + o.path}><code>{o.path}</code></a></dt><dd>{o.text}</dd></div>)}
          <div><dt><a href="/data.csv?range=all"><code>data.csv</code></a></dt><dd>Every daily reservoir reading as a spreadsheet.</dd></div>
        </dl>
      </section>
    </>
  );
}
