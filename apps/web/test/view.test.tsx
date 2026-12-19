import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { OverviewView } from "../src/components/data/OverviewView.js";
import { Unavailable } from "../src/components/Unavailable.js";
import { SiteFooter } from "../src/components/layout/SiteFooter.js";
import type { DailyRow } from "../src/lib/api.js";
import { explainFlag } from "../src/lib/flags.js";
import { down, meta, rows } from "./fixtures.js";

const now = new Date("2026-12-06T12:00:00.000Z");
const render = (data: DailyRow[], at = now) =>
  renderToStaticMarkup(<OverviewView daily={{ ok: true, data, meta }} window="season" now={at} />);
const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'");

describe("overview page", () => {
  it("a failed API call shows no numbers", () => {
    const html = renderToStaticMarkup(<OverviewView daily={down} window="season" now={now} />);
    assert.match(html, /Data unavailable/);
    assert.match(html, /API unreachable/);
    assert.doesNotMatch(text(html), /\d/);
  });

  it("no rows renders no numbers", () => {
    const html = render([]);
    assert.match(html, /No reservoir data yet/);
    assert.doesNotMatch(text(html), /\d/);
  });

  it("shows the API values with their labels, flags and note", () => {
    const html = render(rows);
    const t = text(html);
    assert.match(t, /657\.29/);
    assert.match(t, /18\.3|18\.2/);
    assert.match(t, /05 Dec 2026/);
    assert.match(html, /measured/);
    assert.match(html, /derived/);
    assert.match(t, /flag: negative_inflow/);
    assert.match(t, /net of the western powerhouse draw/);
    assert.match(t, /Flagged days are kept and shown, not hidden/);
    assert.doesNotMatch(t, /NaN|undefined|Infinity/);
  });

  it("an old level raises a banner, a current one does not", () => {
    assert.match(text(render(rows, new Date("2026-12-12T12:00:00Z"))), /Stale · last level 05 Dec 2026/);
    assert.doesNotMatch(text(render(rows, new Date("2026-12-05T12:00:00Z"))), /Stale|Delayed/);
  });

  it("FIN = 0 is shown as not computed, never as a measured zero", () => {
    const t = text(render([{ ...rows[2]!, inflow_measured_cumecs: 0, inflow_derived_cumecs: null, outflow_cumecs: null, storage_mcm: null, inflow_derived_flags: ["outflow_missing"] }]));
    assert.match(t, /CWC sent 0, which means not computed/);
    assert.match(t, /Not reported by CWC for this day/);
    assert.ok(t.includes(explainFlag("outflow_missing").text));
  });

  it("a level typo is left off the chart and listed", () => {
    const d = (day: string, level_m: number): DailyRow => ({ ...rows[2]!, day, level_m, storage_mcm: null });
    const t = text(render([d("2026-12-01", 656.8), d("2026-12-02", 200.438), d("2026-12-03", 656.6)]));
    assert.match(t, /likely typing errors in the CWC record: 200\.44 m on 02 Dec 2026/);
  });

  it("a flagged value keeps its mark on the chart", () => {
    assert.match(render(rows), /data-flagged="2026-12-05"/);
  });

  it("footer carries the disclaimer and the authority link", () => {
    const html = renderToStaticMarkup(<SiteFooter />);
    assert.match(html, /Not an official warning\. For flood warnings follow CWC and the Maharashtra Water Resources Department\./);
    assert.match(html, /href="https:\/\/ffs\.india-water\.gov\.in\/"/);
    assert.match(renderToStaticMarkup(<Unavailable error="x" />), /role="status"/);
  });
});
