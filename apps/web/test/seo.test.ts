import assert from "node:assert/strict";
import { describe, it } from "node:test";
import robots from "../src/app/robots.js";
import sitemap from "../src/app/sitemap.js";
import { DISCLAIMER_TEXT, PUBLIC_CHAPTERS, SITE } from "../src/lib/site.js";
import { structuredData } from "../src/lib/structured-data.js";

describe("sitemap", () => {
  it("lists exactly the public chapters", () => {
    assert.deepEqual(PUBLIC_CHAPTERS, ["/", "/rain", "/rivers", "/lake", "/forecast", "/years", "/about", "/api"]);
    assert.deepEqual(sitemap().map((e) => e.url), PUBLIC_CHAPTERS.map((p) => new URL(p, SITE.url).toString()));
  });
});

describe("robots", () => {
  const r = robots();
  const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;

  it("allows the site, keeps crawlers off the live pass-through and points at the sitemap", () => {
    assert.equal(rule.allow, "/");
    assert.ok([rule.disallow].flat().includes("/live/"));
    assert.equal(r.sitemap, new URL("/sitemap.xml", SITE.url).toString());
  });
});

describe("structured data", () => {
  const data = structuredData() as Record<string, unknown>[];
  const dataset = data.find((d) => d["@type"] === "Dataset") ?? {};

  it("describes the site and the dataset", () => {
    assert.deepEqual(data.map((d) => d["@type"]), ["WebSite", "Dataset"]);
    assert.equal(dataset.isAccessibleForFree, true);
  });

  it("does not put CWC readings under our license", () => {
    // The Dataset includes CWC readings, which are covered by neither MIT nor CC BY 4.0.
    assert.equal(dataset.license, undefined);
    assert.match(String(dataset.creditText), /Central Water Commission/);
    assert.match(String(dataset.usageInfo), /not covered/);
  });

  it("carries the disclaimer", () => {
    assert.ok(JSON.stringify(dataset).includes(DISCLAIMER_TEXT));
  });

  it("cannot close the script tag it is written into", () => {
    assert.ok(!JSON.stringify(data).toLowerCase().includes("</script"));
  });
});
