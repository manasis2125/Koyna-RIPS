/**
 * The installable app (PWA) of the public site. The rule that matters: an installed app must never show old figures as
 * current. So the service worker keeps only files that cannot carry data (build assets, icons, the offline page); every
 * page, the /live pass-through and every data file always come from the network, and with no network a page gives way
 * to the offline page, which shows no figure.
 */
import { PWA, SITE, THEME_COLORS } from "./site.js";

export const CACHE_PREFIX = "koyna-rifs-";
export const OFFLINE_PATH = "/offline";

/** One cache per build, so a deploy can drop everything the previous build stored. */
export const cacheName = (buildId: string): string => `${CACHE_PREFIX}${buildId}`;

/** Build id of this deployment (fixed at build time, the routes using it are static). */
export const buildId = (env: Record<string, string | undefined> = process.env): string =>
  env.VERCEL_DEPLOYMENT_ID ?? env.VERCEL_GIT_COMMIT_SHA ?? "dev";

/**
 * May the worker keep this address? Self-contained on purpose: its source is copied into the worker as it is.
 * Build assets have a content hash in their name, so a cached copy is never out of date. An address with a query is
 * never kept: the cache is keyed by the full address, so /offline?_rsc=… (a page-data request) would add one copy per
 * query, and it is not the offline page anyway.
 */
export function isCacheable(pathname: string, search = ""): boolean {
  if (search) return false;
  if (pathname.startsWith("/_next/static/") || pathname.startsWith("/icons/")) return true;
  return pathname === "/icon.svg" || pathname === "/offline";
}

/** The worker script, served from /sw.js. */
export function serviceWorkerSource(build: string): string {
  const cache = JSON.stringify(cacheName(build));
  const offline = JSON.stringify(OFFLINE_PATH);
  const prefix = JSON.stringify(CACHE_PREFIX);
  const precache = JSON.stringify([OFFLINE_PATH, "/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png"]);
  return `"use strict";
const CACHE = ${cache};
const OFFLINE = ${offline};
// Bound to a fixed name: a production build renames the function itself.
const isCacheable = ${isCacheable.toString()};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(${precache})).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(${prefix}) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
    return;
  }
  if (!isCacheable(url.pathname, url.search)) return;
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
`;
}

/** The web app manifest, served from /manifest.webmanifest on the public site only. */
export function webManifest(): Record<string, unknown> {
  return {
    name: SITE.longName,
    short_name: PWA.shortName,
    description: SITE.description,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: THEME_COLORS.dark,
    theme_color: THEME_COLORS.dark,
    lang: "en-IN",
    categories: ["weather", "utilities", "education"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
