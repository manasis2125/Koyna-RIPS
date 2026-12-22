import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  const first = (r: ReturnType<typeof robots>) => (Array.isArray(r.rules) ? r.rules[0] : r.rules);

  it("allows the site, keeps crawlers off the live pass-through and points at the sitemap", () => {
    const r = robots({});
    const rule = first(r);
    assert.equal(rule.allow, "/");
    assert.ok([rule.disallow].flat().includes("/live/"));
    assert.equal(r.sitemap, new URL("/sitemap.xml", SITE.url).toString());
  });

  it("keeps crawlers off the whole admin site, which a 404 would not", () => {
    const r = robots({ SITE_PART: "admin" });
    const rule = first(r);
    assert.equal(rule.allow, undefined);
    assert.deepEqual([rule.disallow].flat(), ["/"]);
    assert.equal(r.sitemap, undefined);
  });
});

describe("canonical addresses", () => {
  const source = (route: string) =>
    readFileSync(new URL(`../src/app/(public)${route === "/" ? "" : route}/page.tsx`, import.meta.url), "utf8");

  it("every public chapter names itself as canonical", () => {
    for (const route of PUBLIC_CHAPTERS) assert.ok(source(route).includes(`alternates: { canonical: "${route}" }`), route);
  });

  it("the offline page names itself and stays out of search results", () => {
    const s = source("/offline");
    assert.ok(s.includes('alternates: { canonical: "/offline" }'));
    assert.ok(s.includes("index: false"));
  });

  it("the root layout sets none, or every page would point at /", () => {
    assert.ok(!readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8").includes("canonical"));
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
