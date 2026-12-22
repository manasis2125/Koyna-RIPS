import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { isAdminPath, NOT_FOUND_PATH, routeDecision, sitePart } from "../src/lib/site-part.js";

const ADMIN = ["/admin", "/admin/runs/12", "/login", "/no-access", "/api/auth/get-session"];
const PUBLIC = ["/", "/rain", "/rivers", "/lake", "/forecast", "/years", "/about", "/api", "/data.csv", "/live/status", "/openapi.json"];
const SHARED = ["/scene/scene.json", "/map/relief.webp", "/data/koyna-rivers.geojson", "/files/koyna_eac.csv"];

describe("site part", () => {
  it("is public unless the setting is exactly admin", () => {
    for (const v of [undefined, "", "Admin", "admin ", "1", "both"]) assert.equal(sitePart({ SITE_PART: v }), "public");
    assert.equal(sitePart({ SITE_PART: "admin" }), "admin");
  });

  it("the public site refuses every admin address and serves the rest", () => {
    for (const p of ADMIN) assert.equal(routeDecision("public", p), "not-found", p);
    for (const p of PUBLIC) assert.equal(routeDecision("public", p), "serve", p);
  });

  it("serves the app files only on the public site", () => {
    for (const p of ["/sw.js", "/manifest.webmanifest", "/offline", "/sitemap.xml"]) {
      assert.equal(routeDecision("public", p), "serve", p);
      assert.equal(routeDecision("admin", p), "not-found", p);
    }
  });

  it("serves robots.txt on both, so the admin site can tell crawlers to stay out (a 404 means allow all)", () => {
    for (const part of ["public", "admin"] as const) assert.equal(routeDecision(part, "/robots.txt"), "serve", part);
  });

  it("the admin site asks for a session under /admin and refuses the public pages", () => {
    assert.equal(routeDecision("admin", "/admin"), "session");
    assert.equal(routeDecision("admin", "/admin/users"), "session");
    for (const p of ["/login", "/no-access", "/api/auth/sign-out"]) assert.equal(routeDecision("admin", p), "serve", p);
    assert.equal(routeDecision("admin", "/"), "to-admin");
    for (const p of PUBLIC.filter((x) => x !== "/")) assert.equal(routeDecision("admin", p), "not-found", p);
  });

  it("knows every page folder of the (admin) group, so a new one cannot open on the public site", () => {
    const folders = readdirSync(new URL("../src/app/(admin)", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory());
    assert.ok(folders.length > 0);
    for (const d of folders) assert.ok(isAdminPath(`/${d.name}`), d.name);
  });

  it("both serve the open map files and tables, but not the data export", () => {
    for (const p of SHARED) for (const part of ["public", "admin"] as const) assert.equal(routeDecision(part, p), "serve", p);
    assert.equal(routeDecision("admin", "/data.csv"), "not-found");
  });

  it("serves the not-found page on both, or a refused address would loop", () => {
    for (const part of ["public", "admin"] as const) assert.equal(routeDecision(part, NOT_FOUND_PATH), "serve");
  });

  it("does not mistake similar names for admin pages", () => {
    for (const p of ["/administration", "/login-help", "/api/authors"]) assert.equal(isAdminPath(p), false, p);
  });
});
