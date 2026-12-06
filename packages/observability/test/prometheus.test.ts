import assert from "node:assert/strict";
import { test } from "node:test";
import { renderPrometheus, type Metric } from "../src/prometheus.js";

const gauge = (name: string, samples: Metric["samples"], help = "help text"): Metric => ({ name, type: "gauge", help, samples });

test("renders HELP, TYPE and samples in a deterministic order", () => {
  const out = renderPrometheus([
    gauge("z_last", [{ value: 2 }]),
    gauge("a_first", [{ labels: { b: "2", a: "1" }, value: 1 }]),
  ]);
  assert.equal(out, [
    "# HELP a_first help text",
    "# TYPE a_first gauge",
    'a_first{a="1",b="2"} 1',
    "# HELP z_last help text",
    "# TYPE z_last gauge",
    "z_last 2",
    "",
  ].join("\n"));
});

test("sorts samples by rendered labels so scrapes are stable", () => {
  const out = renderPrometheus([gauge("m", [
    { labels: { k: "b" }, value: 2 },
    { labels: { k: "a" }, value: 1 },
  ])]);
  assert.match(out, /m\{k="a"\} 1\nm\{k="b"\} 2/);
});

test("escapes backslashes, quotes and newlines in label values", () => {
  const out = renderPrometheus([gauge("m", [{ labels: { path: 'a\\b"c\nd' }, value: 1 }])]);
  assert.match(out, /path="a\\\\b\\"c\\nd"/);
});

test("escapes HELP text", () => {
  const out = renderPrometheus([gauge("m", [{ value: 1 }], "a\\b\nc")]);
  assert.match(out, /# HELP m a\\\\b\\nc/);
});

test("rejects invalid metric names, duplicate names, empty help and non-total counters", () => {
  assert.throws(() => renderPrometheus([gauge("bad name", [{ value: 1 }])]), /invalid metric name/);
  assert.throws(() => renderPrometheus([gauge("m", [{ value: 1 }]), gauge("m", [{ value: 2 }])]), /duplicate/);
  assert.throws(() => renderPrometheus([gauge("m", [{ value: 1 }], "")]), /help/);
  assert.throws(
    () => renderPrometheus([{ name: "requests", type: "counter", help: "h", samples: [{ value: 1 }] }]),
    /_total/,
  );
});

test("rejects invalid label names and non-finite values", () => {
  assert.throws(() => renderPrometheus([gauge("m", [{ labels: { "bad-label": "x" }, value: 1 }])]), /label/);
  assert.throws(() => renderPrometheus([gauge("m", [{ value: Number.NaN }])]), /finite/);
  assert.throws(() => renderPrometheus([gauge("m", [{ value: Number.POSITIVE_INFINITY }])]), /finite/);
});

test("renders negative zero as zero and an empty list as empty text", () => {
  assert.match(renderPrometheus([gauge("m", [{ value: -0 }])]), /m 0$/m);
  assert.equal(renderPrometheus([]), "");
});
