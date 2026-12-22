import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cacheName, CACHE_PREFIX, isCacheable, OFFLINE_PATH, serviceWorkerSource, webManifest } from "../src/lib/pwa.js";
import { THEME_COLORS } from "../src/lib/site.js";

// Every address that carries a figure must come from the network, or an installed app could show old data as current.
const NETWORK_ONLY = [
  "/", "/rain", "/rivers", "/lake", "/forecast", "/years", "/about", "/api",
  "/live/status", "/live/reservoir/latest", "/data.csv", "/openapi.json", "/files/koyna_eac.csv",
  "/scene/scene.json", "/map/relief.webp", "/data/koyna-rivers.geojson", "/sw.js", "/manifest.webmanifest",
];
const CACHED = ["/_next/static/chunks/app.js", "/_next/static/media/anek.woff2", "/icons/icon-192.png", "/icon.svg", OFFLINE_PATH];

describe("service worker cache policy", () => {
  it("caches only static assets, icons and the offline page", () => {
    for (const p of CACHED) assert.equal(isCacheable(p), true, p);
  });

  it("never caches pages, the live pass-through or data files", () => {
    for (const p of NETWORK_ONLY) assert.equal(isCacheable(p), false, p);
  });

  it("never caches an address with a query, so /offline?_rsc=… cannot pile up one copy per query", () => {
    for (const p of CACHED) assert.equal(isCacheable(p, "?_rsc=1a2b"), false, p);
    assert.equal(isCacheable(OFFLINE_PATH, ""), true);
  });

  it("names the cache after the build", () => {
    assert.equal(CACHE_PREFIX, "koyna-rifs-");
    assert.equal(cacheName("abc"), "koyna-rifs-abc");
  });
});

describe("service worker source", () => {
  const src = serviceWorkerSource("abc");

  it("is valid JavaScript", () => {
    assert.doesNotThrow(() => new Function(src));
  });

  it("uses this build's cache, falls back to the offline page and removes old caches", () => {
    for (const s of ['"koyna-rifs-abc"', '"/offline"', "caches.delete", "skipWaiting", "clients.claim"]) assert.ok(src.includes(s), s);
  });

  it("carries the same cache policy as the tested function", () => {
    assert.ok(src.includes(isCacheable.toString()));
  });
});

describe("web manifest", () => {
  const m = webManifest() as { start_url: string; scope: string; display: string; theme_color: string; icons: { sizes: string; purpose?: string }[] };

  it("opens the public site full screen", () => {
    assert.equal(m.start_url, "/");
    assert.equal(m.scope, "/");
    assert.equal(m.display, "standalone");
    assert.equal(m.theme_color, THEME_COLORS.dark);
  });

  it("lists the 192, 512 and maskable icons", () => {
    assert.ok(m.icons.some((i) => i.sizes === "192x192"));
    assert.ok(m.icons.some((i) => i.sizes === "512x512" && i.purpose !== "maskable"));
    assert.ok(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));
  });
});

describe("service worker source after minification", () => {
  // Production builds rename functions; the worker must not depend on the name isCacheable keeps.
  it("still answers static assets when the copied function is renamed", async () => {
    const source = serviceWorkerSource("test").replace("function isCacheable(", "function h(");
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = { location: { origin: "https://example.org" }, addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; } };
    const caches = { match: () => Promise.resolve(undefined), open: () => Promise.resolve({ put: () => undefined }) };
    new Function("self", "caches", "fetch", source)(self, caches, () => Promise.resolve({ ok: false }));
    let responded = false;
    const event = {
      request: { method: "GET", mode: "no-cors", url: "https://example.org/_next/static/chunks/app.js" },
      respondWith: () => { responded = true; },
    };
    assert.doesNotThrow(() => handlers.fetch(event));
    assert.equal(responded, true);
  });
});

describe("service worker fetch with a query", () => {
  it("leaves /offline?_rsc=… to the network and stores nothing", () => {
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = { location: { origin: "https://example.org" }, addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; } };
    let opened = false;
    const caches = { match: () => Promise.resolve(undefined), open: () => { opened = true; return Promise.resolve({ put: () => undefined }); } };
    new Function("self", "caches", "fetch", serviceWorkerSource("test"))(self, caches, () => Promise.resolve({ ok: true, clone: () => ({}) }));
    let responded = false;
    handlers.fetch({
      request: { method: "GET", mode: "cors", url: "https://example.org/offline?_rsc=1a2b" },
      respondWith: () => { responded = true; },
    });
    assert.equal(responded, false);
    assert.equal(opened, false);
  });
});
