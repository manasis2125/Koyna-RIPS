# Koyna RIFS open-source v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Package the live Koyna RIFS as a mature open-source project: community files, new logo, installable PWA with SEO, a Zensical docs site on GitHub Pages with Archify diagrams, a new README, a tidy issue tracker, and the v1.0.0 release.

**Architecture:** Six small PRs off fresh `origin/main`, merged in order, then GitHub-side work (issues, tag, release) and a hand-over list. The PWA lives only in the public part of `apps/web` (`sitePart() !== "admin"`); the worker is served from a route handler so its cache name is fixed per build. The docs site is built only in GitHub Actions from committed files.

**Tech Stack:** Next.js 16 / React 19 (`apps/web`), `tsx --test`, sharp (already in the lockfile through Next) for PNG icons, Zensical (Python, pinned), GitHub Actions + `actions/deploy-pages`, Archify skill, `gh` CLI as Satwik-1234, Vercel CLI.

**Spec:** `docs/superpowers/specs/2026-12-22-open-source-v1-design.md`

## Global Constraints

- Repo is public: never commit secrets, `.env*`, raw CWC data, `clientIpAddress`, `docs/orw/`; never print keys or connection strings.
- Work only in this worktree; never touch `E:\Koyna-RIFS`. Each PR branches from fresh `origin/main`.
- **Ask the user before every commit, push, merge, deploy, release, tag, issue/label/milestone action.**
- Commit as: `git -c user.name="SATWIK KAMLAKAR UDUPI" -c user.email="203394785+Satwik-1234@users.noreply.github.com" commit …`, message ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; PR bodies end with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Licenses: code MIT, docs and diagrams CC BY 4.0; CWC FFS data under neither.
- Repository: `manasis2125/Koyna-RIPS`; docs address `https://manasis2125.github.io/Koyna-RIPS/`; public site `https://koyna-rifs.vercel.app`; admin `https://koyna-rifs-admin.vercel.app`; API `https://koyna-rifs-edge.koyna-api.workers.dev`.
- Public site CSP unchanged (`worker-src 'self' blob:`, `connect-src 'self'`). No inline `<script>` added except JSON-LD (not executable).
- Digits in `.tsx` copy go in `src/lib/*.ts` (`npm run check:no-literals -w @koyna/web`).
- Every number keeps its measured / derived / forecast label; forecasts keep the not-an-official-warning disclaimer.
- Do not touch the relay, cron, Hyperdrive ids, Worker name, schema or models.
- Vercel: CLI at `E:\dev-cache\npm-cache\_npx\69f9afb961c37556\node_modules\.bin\vercel`, team `reservior-forecast`, `MSYS_NO_PATHCONV=1` in Git Bash.
- CI (`.github/workflows/ci.yml`) must pass on every PR.

## Review Focus

1. **Offline after a visit:** a visitor opens the installed app with no network → sees the offline page with no figure, never a cached dashboard. Test in Task 3 (`isCacheable` refuses every page path, `/live/*`, `/data*`, `/files/*`, `*.csv`, `*.json`).
2. **New deploy, old worker:** after a deploy the old cache is deleted and new static assets load. Test in Task 3 (cache name contains the build id; activate handler deletes every other `koyna-rifs-` cache).
3. **Admin deployment:** `koyna-rifs-admin` must not register a worker or link a manifest. Test in Task 3 (`routeDecision("admin", "/sw.js")` and `"/manifest.webmanifest"` are `not-found`; registration component only in `(public)/layout.tsx`) and checked live in Task 5.
4. **Search engines indexing admin or pass-through:** robots disallows `/live/`, and sitemap lists only the eight public chapters. Test in Task 4.
5. **Private file in the docs site:** a page under `docs/orw/` or `.env` must never be built. Checked in Task 9 (CI build lists no `orw` path; `exclude_docs` set).

---

## PR 1 — branch `chore/community-files`

### Task 1: License, community files, templates, spec and plan

**Files:**
- Create: `LICENSE` (MIT, `Copyright (c) 2026 Satwik Kamlakar Udupi and Manasi Sutar`), `LICENSE-docs.md` (CC BY 4.0 summary + legal-code link; covers `docs/`, diagrams, logo; says CWC FFS data belongs to CWC and is not licensed here), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1, contact: GitHub private report), `SECURITY.md`, `CITATION.cff`, `.github/ISSUE_TEMPLATE/{bug.yml,data-question.yml,feature.yml,config.yml}`, `.github/pull_request_template.md`
- Modify: `.gitignore` (add `docs/orw/`, `site/`, `docs/reference/api.md`)
- Add: `docs/superpowers/specs/2026-12-22-open-source-v1-design.md`, this plan

- [ ] **Step 1:** Write the files. `CONTRIBUTING.md`: setup (Node 24, Python 3.12, `npm install`, `pip install -r …`), the commands from AGENTS.md, the non-negotiable rules 1–5 and 9 in one line each, branch/PR flow, "Before you finish" checklist, link to the docs site. `SECURITY.md`: report through GitHub "Report a vulnerability"; never post keys; scope = the three live addresses. `CITATION.cff`: `cff-version: 1.2.0`, title "Koyna RIFS: reservoir inflow monitoring and forecasting for Koyna Dam", authors Satwik Kamlakar Udupi, Manasi Sutar, `license: MIT`, `repository-code`, `url: https://koyna-rifs.vercel.app`, `version: 1.0.0`, `date-released: <release date>` (filled in Task 12). Issue `config.yml`: `blank_issues_enabled: false`, contact links to the live site and to CWC FFS for official warnings. PR template: checklist from AGENTS.md "Before you finish" + "no secrets/raw data".
- [ ] **Step 2:** Verify: `git check-ignore docs/orw/x site/x` prints both; `npx --yes cffconvert --validate` passes (or `pip install cffconvert && cffconvert --validate`).
- [ ] **Step 3:** Ask; commit; ask; push; open PR "Community files, license and the v1 design"; CI green; ask; `gh pr merge --merge`.

## PR 2 — branch `feat/brand-logo`

### Task 2: Logo A and generated icons

**Files:**
- Create: `docs/assets/brand/logo.svg` (concept A, 64×64 viewBox: rounded tile `#123c4d`, water `#3fa9d6`, dam wall `#e9f1f4`, amber `#f2a541` solid-then-dotted rising line), `docs/assets/brand/mark.svg` (simplified for ≤32 px: tile, wall, water, one amber line, no dashes), `docs/assets/brand/logo-wordmark.svg` (mark + "Koyna RIFS" as outlined paths or system font stack), `apps/web/scripts/brand-icons.mjs`
- Modify: `apps/web/src/app/icon.svg` (← `mark.svg`)
- Generated and committed: `apps/web/public/icons/{icon-192.png,icon-512.png,maskable-512.png,apple-touch-icon.png}`, `apps/web/src/app/opengraph-image.png` (1200×630, tile + wordmark + `SITE.description` first sentence, no live figure), `docs/assets/brand/social-preview.png` (1280×640 for GitHub)

- [ ] **Step 1:** Draw the three SVGs from mockup A; show the user the large and 16/32 px renders (browser pane or `SendUserFile`) and get a yes before continuing.
- [ ] **Step 2:** Write `brand-icons.mjs` (sharp; maskable = mark at 80 % on a full-bleed `#123c4d` square; apple-touch 180×180 no transparency). Run `node apps/web/scripts/brand-icons.mjs`; check sizes with `node -e` + sharp metadata: 192, 512, 512, 180, 1200×630, 1280×640.
- [ ] **Step 3:** `npm run build -w @koyna/web` (with `API_BASE_URL=http://127.0.0.1:9`) passes.
- [ ] **Step 4:** Ask; commit; push; PR "New logo and app icons"; CI green; ask; merge.

## PR 3 — branch `feat/pwa-seo`

### Task 3: Manifest, service worker, offline page

**Files:**
- Create: `apps/web/src/lib/pwa.ts`, `apps/web/src/app/sw.js/route.ts`, `apps/web/src/app/manifest.webmanifest/route.ts`, `apps/web/src/components/layout/RegisterServiceWorker.tsx`, `apps/web/src/app/(public)/offline/page.tsx`
- Modify: `apps/web/src/app/(public)/layout.tsx` (render `<RegisterServiceWorker />`; `metadata.manifest = "/manifest.webmanifest"`), `apps/web/src/lib/site.ts` (offline copy, `PWA` constants: short name "Koyna RIFS", background/theme colours = `THEME_COLORS.dark`)
- Test: `apps/web/test/pwa.test.ts`, extend `apps/web/test/site-part.test.ts`

**Interfaces:**
- Produces: `CACHE_PREFIX = "koyna-rifs-"`; `cacheName(buildId: string): string`; `isCacheable(pathname: string): boolean` (true only for `/_next/static/`, `/icons/`, `/icon.svg`, `/offline`); `OFFLINE_PATH = "/offline"`; `serviceWorkerSource(buildId: string): string` (embeds `isCacheable` via `.toString()`); `webManifest(): Record<string, unknown>`.
- Build id: `process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"`; both routes `export const dynamic = "force-static"`; `/sw.js` answers `Content-Type: text/javascript; charset=utf-8`, `Cache-Control: no-cache`.

- [ ] **Step 1: Failing tests** in `pwa.test.ts`:
  - `isCacheable` true for `/_next/static/chunks/a.js`, `/icons/icon-192.png`, `/icon.svg`, `/offline`; false for `/`, `/rain`, `/rivers`, `/lake`, `/forecast`, `/years`, `/about`, `/api`, `/live/status`, `/data.csv`, `/openapi.json`, `/files/koyna_eac.csv`, `/scene/scene.json`, `/map/relief.webp`, `/data/koyna-rivers.geojson`.
  - `cacheName("abc") === "koyna-rifs-abc"`.
  - `serviceWorkerSource("abc")` includes `"koyna-rifs-abc"`, `"/offline"`, `caches.delete`, `skipWaiting`, `clients.claim`, and `new Function(src)` does not throw (syntax check).
  - `webManifest()` has `start_url "/"`, `scope "/"`, `display "standalone"`, icons for 192, 512 and one with `purpose "maskable"`, `theme_color === THEME_COLORS.dark`.
  - In `site-part.test.ts`: `routeDecision("admin", p) === "not-found"` for `/sw.js`, `/manifest.webmanifest`, `/offline`; `"serve"` on public.
- [ ] **Step 2:** `npm test -w @koyna/web` → the new tests fail (module missing).
- [ ] **Step 3: Implement.** Worker behaviour: install caches `/offline`, `/icon.svg`, the 192/512 icons; fetch: same-origin GET only; `isCacheable` → cache-first then network and store; navigation requests → network, on failure `caches.match("/offline")`; everything else → not intercepted. Activate deletes every cache starting with `CACHE_PREFIX` other than the current one. `RegisterServiceWorker`: client component, `useEffect` registers `/sw.js` only when `process.env.NODE_ENV === "production"` and `"serviceWorker" in navigator`; renders nothing. Offline page: heading "You are offline", text saying no figures are shown offline so that nothing old looks current, the latest CWC reading appears when the connection returns, link to `/`, the disclaimer line from `DISCLAIMER_TEXT`; no number.
- [ ] **Step 4:** `npm test -w @koyna/web`, `npm run typecheck`, `npm run check:no-literals -w @koyna/web`, web build — all pass.

### Task 4: Sitemap, robots, Open Graph, JSON-LD

**Files:**
- Create: `apps/web/src/app/sitemap.ts`, `apps/web/src/app/robots.ts`, `apps/web/src/lib/structured-data.ts`, `apps/web/src/components/layout/StructuredData.tsx`
- Modify: `apps/web/src/app/layout.tsx` (`openGraph.images`, `twitter: { card: "summary_large_image" }`, `alternates.canonical: "/"`), `apps/web/src/app/(public)/page.tsx` (render `<StructuredData />`), `apps/web/src/lib/site.ts` (`PUBLIC_CHAPTERS = ["/", "/rain", "/rivers", "/lake", "/forecast", "/years", "/about", "/api"]`, `DOCS_URL`)
- Test: `apps/web/test/seo.test.ts`

**Interfaces:**
- Produces: `structuredData(): object[]` — `WebSite` (name, url, description) and `Dataset` (name, description naming measured CWC FFS, derived water balance and forecast series, `url`, `license: "https://creativecommons.org/licenses/by/4.0/"` (our derived and forecast series; the description says the measured CWC readings remain CWC's), `isAccessibleForFree: true`, `creator` = the two authors, `spatialCoverage` "Koyna (Shivsagar) reservoir, Maharashtra, India", `distribution` = `/data.csv` and the API `openapi.json`, `disambiguatingDescription` = `DISCLAIMER_TEXT`).

- [ ] **Step 1: Failing tests:** `sitemap()` returns exactly `PUBLIC_CHAPTERS` under `SITE.url`; `robots()` allows `/`, disallows `/live/`, names `${SITE.url}/sitemap.xml`; `structuredData()` has types `WebSite` and `Dataset`, Dataset `license` is the CC BY 4.0 URL, its text contains `DISCLAIMER_TEXT`; `JSON.stringify` of it contains no `</script`.
- [ ] **Step 2:** Run, see them fail; implement; run `npm test -w @koyna/web`, typecheck, no-literals, build — pass.
- [ ] **Step 3:** Local check: `npm run build -w @koyna/web && npx next start` in `apps/web`, then in the built-in browser: `/manifest.webmanifest` JSON, `/sw.js` JS, `/robots.txt`, `/sitemap.xml`, the worker active in DevTools (`navigator.serviceWorker.controller` via javascript_tool), go offline is not simulable → fetch `/offline` and read it.
- [ ] **Step 4:** Ask; commit; push; PR "Installable public site, offline page and search metadata"; CI green; ask; merge.

### Task 5: Deploy the public site and check it live

- [ ] **Step 1:** Ask; from `apps/web` linked to `koyna-rifs`: `vercel deploy --prod` (team `reservior-forecast`).
- [ ] **Step 2:** Check on https://koyna-rifs.vercel.app: every chapter 200; `/manifest.webmanifest`, `/sw.js`, `/robots.txt`, `/sitemap.xml`, `/opengraph-image.png` 200; CSP header unchanged; `/admin` 404; on https://koyna-rifs-admin.vercel.app `/sw.js` and `/manifest.webmanifest` 404 and `/admin` redirects to `/login`. Installability: in the built-in browser, `navigator.serviceWorker.ready` resolves and the manifest parses; record the result.
- [ ] **Step 3:** If the admin site must be redeployed for the shared code (`icon.svg`), ask, then `vercel deploy --prod` for `koyna-rifs-admin` and repeat its checks.

## PR 4 — branch `docs/site`

### Task 6: Zensical site skeleton and pages

**Files:**
- Create: `mkdocs.yml`, `docs/requirements.txt` (`zensical==<latest on PyPI at build time>`), `docs/index.md`, `docs/getting-started.md`, `docs/data-flow.md`, `docs/models/{index.md,water-balance.md,gr4j.md,forecast.md,hydraulics.md,lake-evaporation.md}`, `docs/operations/{index.md,ingest.md,forecast-live-gate.md,migrations.md,deployments.md}`, `docs/contributing.md` (includes `../CONTRIBUTING.md` content or links), `docs/changelog.md` (links to `CHANGELOG.md`), `docs/license.md`
- Existing pages linked into `nav`: `ARCHITECTURE.md`, `SOURCE_CWC_FFS.md`, `DATA_INVENTORY.md`, `MODEL_MASS_BALANCE.md`, `ADMIN_SETUP.md`, `DECISIONS.md`, `PROJECT_CONTEXT.md`, `PROJECT_STRUCTURE.md`, `superpowers/specs/*`

- [ ] **Step 1:** `mkdocs.yml`: `site_name: Koyna RIFS`, `site_url: https://manasis2125.github.io/Koyna-RIPS/`, `repo_url: https://github.com/manasis2125/Koyna-RIPS`, `edit_uri: edit/main/docs/`, `docs_dir: docs`, `exclude_docs: orw/` (+ `superpowers/plans/`), theme logo/favicon `assets/brand/mark.svg`, palette from the site colours, `copyright: Code MIT · Docs CC BY 4.0 · CWC FFS data © CWC`, nav in the spec's order.
- [ ] **Step 2:** Write the new pages from code and existing docs only — every metric quoted exactly as in AGENTS.md (NSE 0.87 / 0.95; KGE 0.76, NSE 0.79 / 0.86; m = 1.49; factors), every number labelled measured/derived/forecast, forecast pages carry the disclaimer, limits stated (spillway unvalidated, factors in-sample, 895 vs 902.05 km²). Runbooks copy commands from `packages/db/README.md`, `docs/ADMIN_SETUP.md`, AGENTS.md; no secret values, only variable names.
- [ ] **Step 3:** `python -m venv .venv-docs && .venv-docs/Scripts/pip install -r docs/requirements.txt && .venv-docs/Scripts/zensical build --clean` → builds with no broken-link warnings for our pages; `site/` has no `orw` path. Add `.venv-docs/` to `.gitignore`. If Zensical rejects a key, adjust config (not content) and note it.

### Task 7: API reference generated from OpenAPI

**Files:**
- Create: `scripts/docs-api.ts`, `scripts/test/docs-api.test.ts`
- Modify: `scripts/package.json` (`"docs:api": "tsx docs-api.ts ../apps/api/openapi.json ../docs/reference/api.md"`)

**Interfaces:**
- Produces: `openApiToMarkdown(spec: OpenApiDoc): string` — title, server URL, then per path and method: summary, description, parameters table (name, in, required, type, description), response codes with descriptions and the schema name; a note that the live JSON is at `/api/v1/openapi.json`.

- [ ] **Step 1: Failing test:** on the real `apps/api/openapi.json`, output contains a heading for each of `/reservoir/latest`, `/reservoir/daily`, `/rain/daily`, `/evaporation/daily`, `/forecast/latest`, `/status`; on a two-path fixture, exact expected Markdown for one parameter row and one response row.
- [ ] **Step 2:** Run (fail) → implement → `npm test -w @koyna/scripts` passes; `npm run docs:api -w @koyna/scripts` writes `docs/reference/api.md` (git-ignored); add `Reference: reference/api.md` to `nav`.

### Task 8: Archify diagrams

**Files:** `docs/assets/diagrams/<name>.html` + `<name>.svg` for: `system-architecture`, `data-flow`, `hourly-ingest-sequence`, `daily-forecast-workflow`, `admin-sign-in-sequence`, `forecast-run-lifecycle`

- [ ] **Step 1:** Invoke the `archify` skill once per diagram with facts from AGENTS.md/ARCHITECTURE.md only (components, schedules `20 * * * *` and 08:30/10:30/12:30 UTC, schemas obs/der/fc/ops/api, relay stores nothing, Worker alone writes, CSP same-origin). Export SVG (fallback PNG, then a browser screenshot, as the spec says).
- [ ] **Step 2:** Show the user each diagram; fix on feedback.
- [ ] **Step 3:** Embed in `docs/index.md`, `docs/data-flow.md`, `ARCHITECTURE.md`, the operations pages: `![…](assets/diagrams/x.svg)` plus "Open interactive version" link. Rebuild; images render.

### Task 9: Docs workflow and Pages

**Files:** Create `.github/workflows/docs.yml`

- [ ] **Step 1:** Jobs: `build` (on `pull_request` and `push` to `main`, paths `docs/**`, `mkdocs.yml`, `apps/api/openapi.json`, `scripts/docs-api.ts`, the workflow): checkout, Node from `.nvmrc`, `npm ci`, `npm run docs:api -w @koyna/scripts`, Python 3.12, `pip install -r docs/requirements.txt`, `zensical build --clean`, fail if `find site -path '*orw*'` prints anything, `actions/upload-pages-artifact` (path `site`). `deploy` (only `push` to `main`, `needs: build`, `permissions: pages: write, id-token: write`, `environment: github-pages`, `actions/deploy-pages`). Top-level `permissions: contents: read`; `concurrency: pages`.
- [ ] **Step 2:** Ask; commit Tasks 6–9; push; PR "Maintainer docs site (Zensical) with Archify diagrams"; the PR build job passes.
- [ ] **Step 3:** Give the user the command for manasis2125 to run in the Terminal panel before merging:
  `gh api -X POST repos/manasis2125/Koyna-RIPS/pages -f build_type=workflow` (if it exists already: `-X PUT … -f build_type=workflow`).
- [ ] **Step 4:** Ask; merge; the deploy job passes; https://manasis2125.github.io/Koyna-RIPS/ answers 200 with the home page, the API page and a diagram (read with the built-in browser).

## PR 5 — branch `docs/readme`

### Task 10: Screenshots and README

**Files:** Create `docs/assets/screenshots/{home.webp,forecast.webp,lake.webp,phone-home.webp}`; rewrite `README.md`

- [ ] **Step 1:** In the built-in browser at 1440×900 (and `mobile` preset for the phone shot) capture the live pages; convert with sharp to WebP ≤ 300 KB each.
- [ ] **Step 2:** README order: centred logo (`docs/assets/brand/logo-wordmark.svg`), one-line pitch, badges row — CI (`actions/workflow/status/manasis2125/Koyna-RIPS/ci.yml`), Docs (`…/docs.yml`), License MIT, Release (`github/v/release/manasis2125/Koyna-RIPS`), Site (`website?url=https://koyna-rifs.vercel.app`), API (`website?url=https://koyna-rifs-edge.koyna-api.workers.dev/api/v1/status&label=API`), Node 24, Python 3.12; disclaimer callout; links (live site, docs, API, admin for officials); screenshots; "What it does" (measured/derived/forecast in three lines with the validated metrics); the system-architecture SVG; quick start (from CONTRIBUTING); repository map (the current table, statuses updated); how to cite (`CITATION.cff`); licenses; acknowledgements (CWC FFS, ECMWF/Open-Meteo, Copernicus DEM, Esri/OSM tiles).
- [ ] **Step 3:** Check every badge URL and link answers (curl -I / browser); the README renders on the PR page.
- [ ] **Step 4:** Ask; commit; push; PR "README for v1"; CI green; ask; merge.

## GitHub tracker

### Task 11: Labels, milestones, issues

- [ ] **Step 1:** Draft all issue texts in `C:\Users\satwik\AppData\Local\Claude-Data\claude_pzs8sxrjxfjjc\side-session-notes\local_06f2499a-92ac-4707-8b36-493ccd9edbc9\issues-draft.md` from `gh pr list --state merged`; show the user the list (titles, labels, milestone, PR links); get a yes.
- [ ] **Step 2:** Create milestones `v1.0.0` and `Monsoon 2027`; labels `models`, `data`, `docs` only if used.
- [ ] **Step 3:** Create the ~10 grouped issues (each body: what was built, PR links, live address if any), milestone `v1.0.0`, then close each as completed with a comment naming the PRs. Include one for this work (PRs 1–5).
- [ ] **Step 4:** Reopen #21 and #25 with a comment (closed as completed, work not done; milestone `Monsoon 2027`). Comment on #22 (local branch `feat/cea-daily-report`; its migration must be renumbered after 0010, now 0011) and #17 (deployed; end-to-end sign-in check and own OAuth client still open).
- [ ] **Step 5:** Open: "Use our own Google OAuth client in Neon Auth" (security, ops), "Backfill lake evaporation to 2017" (backend, science), "WebSockets for live updates (not built)" (enhancement, backend). Put open science items in `Monsoon 2027` where they belong.

## Release

### Task 12: CHANGELOG, decision log, v1.0.0

**Files:** Create `CHANGELOG.md`; modify `CITATION.cff` (`date-released`), `docs/DECISIONS.md` (rows: license; Zensical docs on Pages; Archify diagrams; PWA offline rule; v1.0.0), `docs/PROJECT_CONTEXT.md` and `AGENTS.md` (docs site and PWA live)

- [ ] **Step 1:** `CHANGELOG.md` (Keep a Changelog): `## [1.0.0] - <date>` grouped Added/Changed/Fixed by area from the merged PRs, with PR links; link footer to the release.
- [ ] **Step 2:** Ask; branch `chore/release-1.0.0`; commit; push; PR; CI green; ask; merge.
- [ ] **Step 3:** Ask to delete the draft `v0.1.0` (`gh release delete v0.1.0 --yes`; the tag only if it exists and the user agrees).
- [ ] **Step 4:** Ask; `git tag -a v1.0.0 -m "Koyna RIFS 1.0.0" origin/main` (as the Satwik author) and push the tag; `gh release create v1.0.0 --title "Koyna RIFS 1.0.0" --notes-file <notes>` (notes: highlights, live links, disclaimer, the CHANGELOG section); close milestone `v1.0.0`.

## Hand-over

### Task 13: Repository settings and the user's own steps

- [ ] **Step 1:** Give the user the commands for manasis2125 (Terminal panel):
  `gh repo edit manasis2125/Koyna-RIPS --description "Public-interest monitoring and 4-day inflow forecast for Koyna Dam, Maharashtra: CWC data, water balance, GR4J. Not an official warning." --homepage https://koyna-rifs.vercel.app --add-topic hydrology,reservoir,flood-forecasting,gr4j,water-balance,inflow-forecasting,open-data,maharashtra,india,nextjs,cloudflare-workers,neon,pwa`
  and `gh api -X PUT repos/manasis2125/Koyna-RIPS/private-vulnerability-reporting`.
- [ ] **Step 2:** Verify with `gh api repos/manasis2125/Koyna-RIPS --jq '{description,homepage,topics,has_pages}'`.
- [ ] **Step 3:** Write the to-do list in the final report: Search Console (URL-prefix property for `https://koyna-rifs.vercel.app/`, HTML-tag method → we add the token to `metadata.verification.google` in a follow-up PR, or HTML file in `apps/web/public/`; submit `sitemap.xml`), Bing Webmaster Tools (import from Search Console), upload `docs/assets/brand/social-preview.png` under Settings → Social preview, own Google OAuth client, delete the stale remote branches (list from the brief), optionally connect Zenodo for a DOI.
