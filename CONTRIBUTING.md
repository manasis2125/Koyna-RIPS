# Contributing to Koyna RIFS

Thank you for helping. Koyna RIFS is a solo academic, public-interest project, so small, well-explained changes are
easiest to accept. Read `AGENTS.md` and `docs/PROJECT_CONTEXT.md` first: they hold the rules every change must keep.
The maintainer docs are at https://manasis2125.github.io/Koyna-RIPS/.

## The rules that matter most

1. **CWC FFS is the truth.** Never invent, fill in or fake hydrology data. Missing data stays missing.
2. **Label every number** as `measured` (CWC), `derived` (our water balance) or `forecast` (model).
3. **Mass balance must close.** A step that does not close fails; never clip or correct silently.
4. **Provenance on every public figure:** source code, timestamp, QC flag, method version.
5. **No cherry-picking:** all sub-basins, all years, all flags.
6. **Public forecasts are not official warnings**; the disclaimer always shows.
7. **Never commit** secrets, `.env*` files, raw CWC data or `clientIpAddress`. `data/` is ignored except `data/reference/`.

## Set up

You need Node 24 (`.nvmrc`) and Python 3.12.

```bash
npm install
pip install -r packages/db/requirements.txt -r models/requirements.txt
```

Secrets live only in `.env.local` files (see `.env.example`); you do not need any to run the tests.

## Check your change

These are the commands CI runs (`.github/workflows/ci.yml`):

```bash
npm run typecheck
npm test
python packages/db/tests/test_migrations.py
python packages/db/tests/test_schema.py
for t in models/tests/test_*.py; do python "$t"; done
npm run build -w @koyna/web          # with API_BASE_URL=http://127.0.0.1:9
npm run check:no-literals -w @koyna/web
```

Run the site locally with `npm run dev:web` (public) or `npm run dev:admin` (admin demo), the API with
`npm run dev:api`.

## Style

- TypeScript strict, ESM, `.js` import suffixes, tests with `tsx --test`.
- Python with type hints; docstrings explain *why*.
- Units: m, MCM, m³/s, mm; ISO 8601 times; a CWC day is the 24 h ending 08:00 IST.
- Digits shown on the site live in `apps/web/src/lib/*.ts`, not in `.tsx` files.
- Match the existing code; do not reformat unrelated files.

## Pull requests

1. Open an issue first for anything bigger than a fix, so we can agree on the approach.
2. Branch from `main`, keep one topic per PR, and fill in the PR checklist.
3. A decision that changes behaviour or scope gets a row in `docs/DECISIONS.md`.
4. Database changes are new Alembic revisions in `packages/db/migrations`; never edit an applied one.

## Licenses

By contributing you agree that your code is released under the MIT License (`LICENSE`) and your documentation,
diagrams and images under CC BY 4.0 (`LICENSE-docs.md`).

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go to the private form in
[SECURITY.md](SECURITY.md).
