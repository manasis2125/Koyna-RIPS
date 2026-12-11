import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReservoirView } from "../src/components/ReservoirView.js";
import { down, okDaily, okLatest, okStatus } from "./fixtures.js";

const now = new Date("2026-12-06T12:00:00.000Z");
const window = { from: "2026-08-09", to: "2026-12-06" };

function text(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
}
/** Visible text outside header, footer and the range control (which carry station code, method version and range labels). */
function bodyText(html: string): string {
  const stripped = html
    .replace(/<header[\s\S]*?<\/header>/g, "")
    .replace(/<footer[\s\S]*?<\/footer>/g, "")
    .replace(/<nav aria-label="History range"[\s\S]*?<\/nav>/g, "");
  return text(stripped);
}

describe("ReservoirView", () => {
  it("renders unavailable state", () => {
    const html = renderToStaticMarkup(
      <ReservoirView latest={down} status={down} daily={down} range="120" window={window} now={now} />,
    );
    assert.match(html, /Data unavailable/);
    assert.match(html, /API unreachable/);
    assert.doesNotMatch(bodyText(html), /\d/);
    assert.match(html, /Not an official warning\. For flood warnings follow CWC and the Maharashtra Water Resources Department\./);
    assert.match(html, /href="https:\/\/ffs\.india-water\.gov\.in\/"/);
  });

  it("one failed source does not hide the others", () => {
    const html = renderToStaticMarkup(
      <ReservoirView latest={okLatest} status={down} daily={down} range="120" window={window} now={now} />,
    );
    assert.match(html, /Data unavailable/);
    assert.match(html, /657\.29/);
  });

  it("label chips present", () => {
    const html = renderToStaticMarkup(
      <ReservoirView latest={okLatest} status={okStatus} daily={okDaily} range="120" window={window} now={now} />,
    );
    assert.match(html, /measured/);
    assert.match(html, /derived/);
    assert.match(html, /flag: negative_inflow/);
    assert.match(html, /-7\.3/);
    assert.match(html, /FIN:raw,FOL:raw,HHS:raw,STR:raw/);
    assert.match(html, /05 Dec 2026/);
    assert.match(html, /Derived inflow is net of the western powerhouse draw/);
    assert.match(html, /06 Dec 2026, 08:00 IST/); // newest_obs_time 02:30Z
    assert.match(html, /06 Dec 2026, 08:21 IST/); // last_finished_at 02:51Z
    assert.match(html, /98\.48/); // 2788.6 MCM / 28.316846592 MCM per TMC
    assert.match(html, /wb-1\.0/);
    assert.doesNotMatch(bodyText(html), /NaN|undefined/);
  });

  it("no ingest rows means a red pill and a plain message", () => {
    const html = renderToStaticMarkup(
      <ReservoirView latest={okLatest} status={{ ...okStatus, data: [] }} daily={okDaily} range="120" window={window} now={now} />,
    );
    assert.match(html, /No ingest has run yet/);
    assert.match(html, /data-freshness="red"/);
  });

  it("no reservoir rows yet renders no numbers", () => {
    const html = renderToStaticMarkup(
      <ReservoirView latest={{ ...okLatest, data: null }} status={down} daily={{ ...okDaily, data: [] }} range="120" window={window} now={now} />,
    );
    assert.match(html, /No reservoir data yet/);
    assert.doesNotMatch(bodyText(html), /\d/);
  });
});
