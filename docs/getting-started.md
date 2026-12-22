# Getting started

You need **Node 24** (see `.nvmrc`) and **Python 3.12**. No secret is needed to build or test.

```bash
git clone https://github.com/manasis2125/Koyna-RIPS.git
cd Koyna-RIPS
npm install
pip install -r packages/db/requirements.txt -r models/requirements.txt
```

## Test

```bash
npm run typecheck
npm test
python packages/db/tests/test_migrations.py
for t in models/tests/test_*.py; do python "$t"; done
```

Database tests that need a Neon branch skip themselves unless `TEST_DATABASE_URL` is set
(see [Database migrations](operations/migrations.md)).

## Run locally

| Command | What it starts |
|---|---|
| `npm run dev:web` | Public site on <http://localhost:3000>. Set `API_BASE_URL` (server only) to the live API to see data; without it every panel says "Data unavailable". |
| `npm run dev:admin` | Admin area demo with a local stand-in for sign-in. |
| `npm run dev:api` | Cloudflare Worker API (`wrangler dev`). |

Secrets live only in `.env.local` files that are never committed; `.env.example` lists the names.

## Build the docs

```bash
python -m venv .venv-docs
.venv-docs/bin/pip install -r docs/requirements.txt   # Windows: .venv-docs\Scripts\pip
npm run docs:api -w @koyna/scripts                     # writes docs/reference/api.md from the OpenAPI file
.venv-docs/bin/zensical serve
```
