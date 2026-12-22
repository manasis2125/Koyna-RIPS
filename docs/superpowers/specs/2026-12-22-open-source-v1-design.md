# Koyna RIFS as a mature open-source project, and v1.0.0 — design

Date: 2026-12-22. Status: draft for approval.

## 1. Intent

Koyna RIFS is live (public site, admin site, Worker API, hourly CWC ingest, daily forecast), but the repository
does not yet read like a finished open-source project: there is no license, no maintainer docs site, no
contributor files, a plain README, a draft `v0.1.0` release and an issue tracker that tells only part of the story.
The audience is thesis reviewers, journalists and future contributors: they must be able to trust it, understand
it and run it. This work packages what exists; it adds no hydrology, model or data feature.

## 2. Goals

1. **Docs site** for maintainers on GitHub Pages: architecture, data flow (CWC FFS → relay → Worker → Neon → web),
   models (wb-1.0, GR4J, fc-1.1, ens-1.0, hyd-1.0, ew-1.0), API reference from `apps/api/openapi.json`, runbooks
   (ingest, forecast live gate, admin setup, migrations), decisions, contributor guide.
2. **Diagrams made with Archify** (tt-a1i/archify, installed as a Claude skill by the user), exported to SVG.
3. **Root README** with badges, the new logo, screenshots, quick start and links.
4. **PWA**: the public site installs on phones; offline it never shows stale data as current.
5. **v1.0.0** of the whole repository: tag, `CHANGELOG.md`, GitHub release notes.
6. **Issue tracker**: grouped issues for past work closed with PR links, open issues for remaining work,
   labels, milestones, templates, community files, `CITATION.cff`.
7. **Discoverability**: repository description, topics, homepage; site metadata, Open Graph image, sitemap,
   robots, structured data; a list of the steps only the user can take.

## 3. Non-goals and anti-goals

- No change to hydrology, models, the database schema, the relay, the cron, Hyperdrive ids or the Worker name.
- No new public data and no change to measured / derived / forecast labels or the disclaimer.
- Anti-goal: the PWA showing yesterday's figures as today's. Offline, the site says it is offline and shows no
  number. Anti-goal: issues that look padded (one per PR). Anti-goal: anything private published (`docs/orw/`,
  `.env*`, raw CWC data, `clientIpAddress`, keys, connection strings).

## 4. Decisions made with the user (2026-12-22)

| Topic | Decision |
|---|---|
| License | **MIT** for code; **CC BY 4.0** for docs and diagrams. CWC FFS data is not ours and is under neither; a `NOTICE`/README note says so. |
| Account | All work as **Satwik-1234** (write access). The repository is a personal repo of manasis2125, so it has no admin role to give: **manasis2125 enables GitHub Pages and sets description, topics and homepage** with commands we prepare. |
| Commit author | Every commit passes `-c user.name="SATWIK KAMLAKAR UDUPI" -c user.email="203394785+Satwik-1234@users.noreply.github.com"`; no global git config is changed. Pushes from Bash use the `gh` credential (active account Satwik-1234). |
| Diagrams | **Archify only** (no Mermaid). |
| Docs source | In **`main`**, built from a feature branch through PRs; GitHub Actions deploys to Pages. |
| Docs tool | **Zensical** (successor to Material for MkDocs by the same team, MIT, reads `mkdocs.yml`). |
| Logo | **Concept A: dam wall, water behind it, an amber line rising (solid = measured, dotted = forecast)**, on the deep teal tile. A simplified mark for 16–32 px. |
| Issues | About ten **grouped** issues for past work, each closed with its PR links; reopen #21 and #25 (closed as completed, work not done); note on #17 and #22; new issues only for work with no issue yet. |

## 5. Approaches considered

- **Docs tool.** Zensical (chosen: maintained, same config format; risk: young, some MkDocs plugins do not run,
  so we use none). Material for MkDocs (stable, but in maintenance mode with an end date that sources disagree
  on). Starlight/Docusaurus (Node, matching the repo, but a full rewrite of the existing Markdown layout).
- **Diagrams.** Archify only (chosen by the user: best looking; cost: separate generated files to keep current).
  Mermaid (text in Markdown, easiest to maintain). Both mixed (proposed, not chosen).
- **Retroactive issues.** Grouped (chosen) or one per PR (26 issues, noisy).
- **Repository settings.** manasis2125 runs them (chosen) or transfer the repository to Satwik-1234 (changes the
  address, remote and secrets; too big for two settings).

## 6. Design

### 6.1 Delivery: small PRs, in this order

Each PR: branch from fresh `origin/main`, CI green, ask before commit, push, merge; deploys and GitHub actions
(issues, labels, release) asked for separately.

1. **Community files** — `LICENSE` (MIT), `LICENSE-docs` (CC BY 4.0), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`
   (Contributor Covenant 2.1), `SECURITY.md` (private reporting through GitHub security advisories; no secrets in
   issues), `CITATION.cff`, `.github/ISSUE_TEMPLATE/` (bug, data question, feature; config with links to the live
   site and the disclaimer), `.github/pull_request_template.md` (checklist from AGENTS.md "Before you finish"),
   `docs/orw/` added to `.gitignore` as a guard.
2. **Logo and brand assets** — `assets/brand/` (or `docs/assets/brand/`): `logo.svg` (full mark), `mark.svg`
   (simplified), `logo-wordmark.svg` (mark + "Koyna RIFS"); `apps/web/src/app/icon.svg` replaced by the
   simplified mark; PNG icons 192, 512 and maskable 512, `apple-touch-icon` 180, generated by a small committed
   script so they can be rebuilt. Colours from the site palette (deep teal tile, water blue, amber forecast).
3. **PWA and site SEO** on `apps/web` (public part only; the admin deployment gets neither manifest nor worker):
   - `app/manifest.ts` (name, short name, start URL `/`, `display: standalone`, theme and background colours from
     `THEME_COLORS`, icons from PR 2).
   - Service worker `public/sw.js`, registered only in production on the public deployment. It caches the
     offline page and versioned static assets (`/_next/static/*`, icons, fonts) only. **Pages, `/live`, API and
     data files are network-only**; when the network fails for a navigation, it serves `/offline`, which shows
     no figure, says the device is offline and that the data shown when online is the latest CWC reading. A new
     build bumps the cache name and deletes old caches.
   - CSP kept as is: `worker-src 'self' blob:` already allows the worker; `default-src 'self'` covers the manifest.
   - `app/sitemap.ts` (all public chapter pages), `app/robots.ts` (public allowed, admin paths and `/live`
     disallowed; admin deployment: disallow all), Open Graph and Twitter image (`opengraph-image` from the new
     logo and site name, no live number), JSON-LD on the home page (`WebSite` + `Dataset` describing the
     measured/derived/forecast series, license, creator, `isAccessibleForFree`, link to the disclaimer),
     canonical URLs.
   - Deploy: Vercel CLI to project `koyna-rifs`, asked first; checked on the live address (manifest, worker,
     offline page, Lighthouse PWA/installability, every public page 200, admin addresses still 404, headers).
4. **Docs site** — `mkdocs.yml` at the repo root read by Zensical, `docs/` as the source, `docs/orw/` excluded.
   Pages (new where marked, otherwise the existing file linked into the nav):
   - Home (what it is, live links, disclaimer), Getting started (new; install, test, run locally).
   - Architecture (`ARCHITECTURE.md` + new data-flow page), Data (`SOURCE_CWC_FFS.md`, `DATA_INVENTORY.md`).
   - Models: water balance wb-1.0 (`MODEL_MASS_BALANCE.md`), GR4J and calibration, forecast fc-1.1 and ens-1.0,
     hydraulics hyd-1.0, lake evaporation ew-1.0 (new short pages summarising the code and studies, figures
     labelled measured/derived/forecast, metrics as in AGENTS.md).
   - API reference: generated Markdown from `apps/api/openapi.json` by a small committed script, run in the docs
     workflow, so it cannot drift.
   - Operations: ingest and backfill, forecast live gate (from `packages/db/README.md`), admin setup
     (`ADMIN_SETUP.md`), migrations (Alembic), deployments (Vercel CLI, Worker), incident notes.
   - Decisions (`DECISIONS.md`), design specs (`docs/superpowers/specs/`), contributor guide (`CONTRIBUTING.md`),
     changelog, license.
   - Diagrams: 4–6 Archify diagrams (system architecture, data flow, hourly ingest sequence, daily forecast
     workflow, admin sign-in sequence, forecast run lifecycle), each kept as Archify source + exported SVG in
     `docs/assets/diagrams/`, the interactive HTML linked from the page.
   - Workflow `.github/workflows/docs.yml`: build on PRs (no deploy), deploy to Pages on push to `main` with
     `actions/deploy-pages`; permissions `pages: write, id-token: write` only in the deploy job.
   - Address: `https://manasis2125.github.io/Koyna-RIPS/` once manasis2125 enables Pages (source: GitHub Actions).
5. **README** — logo, one-line pitch, badges (CI, docs deploy, license MIT, release, live site status via
   shields.io `website` badge, API status via the Worker health endpoint, Node 24, Python 3.12), screenshots of
   the live public site (home 3D map, forecast, lake; light and phone), what it does, the system diagram (Archify
   SVG), quick start, repository map, links to docs and live sites, how to cite, license, disclaimer.
6. **Labels, milestones, issues** — keep the 15 labels, add `data`, `models`, `docs-site`, `pwa` only if used.
   Milestones: `v1.0.0` (closed with the release) and `Monsoon 2027`. Grouped closed issues (about ten):
   forcing and calibration (#1), database (#2, #4, #8, #9), hydraulics (#1), Slice 1 live reservoir (#6, #11),
   forecast backend (#7, #12), public forecast and dashboard (#3, #10, #13), CWC relay (#26, #28), public site
   (#29, #33), admin area (#30, #34, #36), deployment (#31, #32, #35), plus this work's PRs. Reopen #21 and #25
   with a comment. Comment on #22 (branch `feat/cea-daily-report`, migration renumbered after 0010) and #17 (admin
   sign-in still to check end to end). New open issues: own Google OAuth client; lake evaporation backfill to
   2017; WebSockets (not built). Each new or closed issue gets labels and a milestone.
7. **v1.0.0** — `CHANGELOG.md` (Keep a Changelog; v1.0.0 grouped by area, from the merged PRs), tag `v1.0.0` on
   `main` after PRs 1–5 merge, GitHub release with notes and the live links. The draft `v0.1.0` is deleted only
   if the user agrees when asked. `apps/*` and `packages/*` versions are not bumped (private workspaces).
8. **Repository metadata and hand-over** — commands for manasis2125 (Terminal panel): enable Pages from
   Actions; set description, homepage `https://koyna-rifs.vercel.app`, topics (e.g. hydrology, reservoir,
   flood-forecasting, gr4j, water-balance, cloudflare-workers, nextjs, neon, maharashtra, india,
   open-data, pwa). A user to-do list: Google Search Console (verify the Vercel address by HTML file or meta tag,
   submit the sitemap), Bing Webmaster Tools, the own Google OAuth client, enabling private vulnerability
   reporting, social preview image upload, deleting the stale remote branches.

### 6.2 Records

`docs/DECISIONS.md` gets rows for the license, docs tool, Archify, PWA offline rule and v1.0.0; `docs/PROJECT_CONTEXT.md`
and `AGENTS.md` mention the docs site and PWA status once live.

## 7. Constraints

- The repo is public: no secrets, `.env*`, raw CWC data, `clientIpAddress` or `docs/orw/` in any commit.
- `E:\Koyna-RIFS` is never touched; work happens in this worktree from fresh `origin/main`.
- Vercel deploys from the CLI only, team `reservior-forecast`; the GitHub repository stays unconnected.
- Public site CSP stays intact; browser calls stay same-origin.
- CI (`.github/workflows/ci.yml`) must stay green; `check:no-literals` means digits in site copy live in `lib/site.ts`.

## 8. Facts and calls settled after the builder check

- **Repository name is `Koyna-RIPS`** (with a P; `origin` and `SITE.repoUrl` agree). Docs address
  `https://manasis2125.github.io/Koyna-RIPS/`; the project name stays "Koyna RIFS".
- **Private files cannot reach Pages:** the site is built and deployed only in GitHub Actions from committed files,
  and `docs/orw/` is git-ignored, so it never exists there. `exclude_docs` is set as well for local builds
  (*call: if Zensical ignores it, local builds just include it; nothing local is published*).
- **Merging:** `main` is not protected and Satwik-1234 merged the last PRs, so we merge with `gh pr merge` as
  Satwik-1234 after the user's yes; PRs land one after another in this session.
- **Archify:** produces standalone HTML with SVG/PNG export and a zero-dependency CLI. *Call:* the committed
  "source" is Archify's diagram file (its JSON/HTML) plus the exported SVG; if SVG export cannot run here, a
  PNG export, and failing that a screenshot of the HTML in the built-in browser.
- **Public vs admin:** `SITE_PART=admin` marks the admin deployment (decision 2026-12-20). Manifest, worker
  registration, sitemap and an indexable robots file exist only when it is not `admin`; the admin build answers
  `robots: disallow all`. `/live` is the site's own API pass-through and is disallowed in robots. Sitemap pages
  are the fixed chapter list of decision 2026-12-20: `/`, `/rain`, `/rivers`, `/lake`, `/forecast`, `/years`,
  `/about`, `/api`.
- **Screenshots** come from the live public site through the built-in browser, committed under
  `docs/assets/screenshots/` (WebP or PNG, each under about 300 KB). **The Open Graph image is static** (logo, name,
  one-line description), never a live figure.
- **Issue groups** may cite the same PR twice (PR #1 built both forcing/calibration and Phase A hydraulics); the
  grouping is checked against `gh pr list` when the issues are written.
- **Logo** is drawn from mockup A (kept in the session scratchpad) with `THEME_COLORS` and the deep teal of the
  current icon.

## 9. Left to the builder

File names inside `docs/`, nav order, exact badge URLs, screenshot sizes, the icon script's tool (a dependency-free
script or `sharp` if already present), Zensical version pin, the wording of the offline page and issue texts —
within the rules above.
