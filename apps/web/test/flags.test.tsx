import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReservoirView } from "../src/components/ReservoirView.js";
import type { DailyRow } from "../src/lib/api.js";
import { explainFlag, FLAG_TEXT, flagsPresent } from "../src/lib/flags.js";
import { meta, okStatus, rows } from "./fixtures.js";

const now = new Date("2026-12-06T12:00:00.000Z");
const window = { from: "2026-08-09", to: "2026-12-06" };

// A typo next to a missing day: a five-digit derived inflow flagged only time_gap (the ledger's parked case).
const gapRow: DailyRow = {
  ...rows[2]!, day: "2026-12-06", inflow_derived_cumecs: 12070, inflow_derived_flags: ["time_gap", "provisional", "mystery_flag"],
};
const daily = { ok: true as const, data: [...rows, gapRow], meta };
const latest = { ok: true as const, data: gapRow as DailyRow | null, meta };

const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("derived-inflow flags", () => {
  // Every flag computeInflow (packages/ingest) and backCalculateInflow / qcDaily (packages/hydrology) can emit.
  const EMITTED = [
    "outflow_missing", "level_missing", "no_prior_day", "provisional",
    "negative_inflow", "time_gap", "level_out_of_range", "non_increasing_time",
    "level_implausible", "level_beyond_eac", "level_spike", "storage_mismatch", "inflow_zero_not_computed",
  ];

  it("every emitted flag has plain-language text", () => {
    for (const f of EMITTED) {
      const e = explainFlag(f);
      assert.ok(e.known, f);
      assert.notEqual(e.text, f);
    }
    assert.deepEqual(Object.keys(FLAG_TEXT).sort(), [...EMITTED].sort());
  });

  it("time_gap and spike flags warn that the value may be unreliable", () => {
    for (const f of ["time_gap", "level_spike", "level_implausible"]) {
      assert.match(explainFlag(f).text, /may be unreliable/, f);
      assert.equal(explainFlag(f).tone, "caution");
    }
    assert.equal(explainFlag("provisional").tone, "info");
  });

  it("an unknown flag falls back to the raw token", () => {
    assert.deepEqual(explainFlag("mystery_flag"), { flag: "mystery_flag", known: false, text: "mystery_flag", tone: "caution" });
    assert.deepEqual(explainFlag("toString").known, false);
  });

  it("flagsPresent lists each flag once in order of appearance", () => {
    assert.deepEqual(flagsPresent([...rows, gapRow]), ["level_missing", "negative_inflow", "time_gap", "provisional", "mystery_flag"]);
    assert.deepEqual(flagsPresent([{ inflow_derived_flags: null }]), []);
  });

  it("a time_gap fixture shows its explanation on the card, table, chart and glossary", () => {
    const html = decode(renderToStaticMarkup(
      <ReservoirView latest={latest} status={okStatus} daily={daily} range="120" window={window} now={now} />,
    ));
    const gapText = explainFlag("time_gap").text;
    // value card: written out
    assert.ok(html.includes(`flag: time_gap</span><span> — ${gapText}`), "value card explains time_gap");
    // table and chart legend: token with the explanation as title
    assert.ok(html.split(`title="${gapText}" data-flag="time_gap"`).length - 1 >= 2, "table and legend carry the title");
    // chart marker tooltip
    assert.ok(html.includes(`time_gap — ${gapText}`), "chart marker title explains time_gap");
    // glossary: only the flags present, plus the kept-not-hidden note
    assert.match(html, /Flags explained/);
    assert.ok(html.includes(`<dd class="text-ink">${gapText}</dd>`));
    assert.doesNotMatch(html, /<dt[^>]*>outflow_missing<\/dt>/);
    assert.match(html, /Flagged days are kept and shown, not hidden\. The validated metrics .* exclude time_gap days\./);
    // unknown flag: raw token, never hidden
    assert.match(html, /<dt[^>]*>mystery_flag<\/dt><dd class="text-ink">mystery_flag<\/dd>/);
    assert.match(html, /flag: mystery_flag<\/span><\/p>/);
    // provisional is context, not an alarm
    assert.match(html, /<p data-flag="provisional" class="text-xs text-muted">/);
  });
});
