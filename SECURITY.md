# Security policy

## Supported versions

Only the latest release and the live services are supported:

| Service | Address |
|---|---|
| Public site | https://koyna-rifs.vercel.app |
| Admin site (invited officials only) | https://koyna-rifs-admin.vercel.app |
| Public API (Cloudflare Worker) | https://koyna-rifs-edge.koyna-api.workers.dev |

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private form:
https://github.com/manasis2125/Koyna-RIPS/security/advisories/new

Include what you found, how to reproduce it, and what it exposes. Never paste keys, tokens, connection strings or
anyone's personal data into the report; describe them instead. We aim to answer within 7 days.

## What we care about most

- Anything that lets someone change data, start runs, or read the admin area without an invitation.
- Anything that leaks secrets, database credentials or visitors' addresses.
- Anything that makes the public site show a figure with the wrong label (measured / derived / forecast) or
  without the "not an official warning" disclaimer.

Out of scope: denial of service by volume, findings on third-party services (CWC FFS, Vercel, Cloudflare, Neon,
Open-Meteo) themselves, and reports from automated scanners without a working example.
