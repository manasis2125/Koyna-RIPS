# Admin area: setup

## Who can do what

| Person | Role | Can do |
|---|---|---|
| Satwik Udupi (developer) | `system_admin` | Everything, including adding and removing admins |
| Manasi Sutar | `admin` | Starts the CWC ingest and the forecast; adds and removes officials |
| CWC and Maharashtra WRD officials | `official` | Read only: system, runs, accuracy, parameters, APIs, catchment, data, project. No controls, log, database page or list of people |
| Everyone else | none | "No access" |

Officials sign in without an invitation when their verified address is `@cwc.gov.in`, `@wrd.maharashtra.gov.in`, or ends
in `wrd@maharashtra.gov.in`. Plain `maharashtra.gov.in` (all state departments) and `nic.in` (all ministries) are too wide,
so those officers are added by hand. The rule is `ops.is_official_email` in the admin SQL; check it against real officers'
addresses before relying on it. The first visit is written to the list and the change log. Removing such an official
blocks them; adding them again lets them back in. The database enforces every role itself, not only the pages.

Sign-in is through Google only, so an official needs a Google account made with their government address. Google checks
that address once, when the account is made, so block an officer who leaves the department.

Steps only the project owner can do. Nothing here goes into the repository: no password, secret, connection string or
admin email. Do the steps in order; the admin area stays closed until the last one.

Until then the public website answers 404 on `/admin` and `/login`, and the Worker answers 404 on `/api/v1/admin`.

## 1. Neon Auth

1. Neon Console → project → **Auth**: check that it is enabled on the production branch, and copy the **Auth URL**.
2. **Turn email/password sign-in off** (`neon neon-auth config email-password update --enabled false`, or the same
   switch in the Console), then check with `neon neon-auth config email-password get`. This is required for security:
   Neon's Auth URL is public, so otherwise somebody could register an invited person's email with their own password
   before that person first signs in with Google. Do not use "disable sign-up" instead; it may also stop a newly
   invited admin's first Google sign-in.
3. Add the site's address as a trusted domain: `neon neon-auth domain add https://<site address>`.
4. On production, switch "Allow Localhost" off when local testing is done.

## 2. Google

1. Google Cloud Console → APIs & Services → Credentials → OAuth client ID → **Web application**.
2. Authorized redirect URI: `<Auth URL>/callback/google`.
3. Put the client ID and secret into Neon Console → Auth → Google, replacing the shared keys. Shared keys are fine for
   a first test only.

## 3. Database

1. The SQL is revision 0010 (`packages/db/migrations/sql/0010_admin_access.sql`). It needs 0009 first.
2. Apply both to a Neon test branch and run `packages/db/tests/test_schema.py`, then take a backup branch and migrate
   production.
3. In the Neon SQL editor, with your own password and email:

   ```sql
   create role rifs_admin_api_worker login password '<your password>' in role rifs_admin_api;
   insert into ops.admin_user (email, role, name, invited_by) values
     (lower('<Google email>'), 'system_admin', 'Satwik Udupi', 'operator'),
     (lower('<Google email>'), 'admin', 'Manasi Sutar', 'operator');
   ```

   Add one `system_admin` row per address if somebody uses two. The real addresses are not in this repository.

## 4. Cloudflare Worker

1. Hyperdrive → create a config `koyna-admin` with the `rifs_admin_api_worker` login and the direct (not pooled)
   host, with **caching off**.
2. `apps/api/wrangler.toml`: fill in the commented `HD_ADMIN` block with the config's id, and add
   `NEON_AUTH_BASE_URL = "<Auth URL>"` under `[vars]`. Neither is a secret.
3. Deploy the Worker. `GET /api/v1/admin/me` must now answer 401 instead of 404.

## 5. Vercel (admin project)

The admin area is its own Vercel project, made from the same `apps/web`. The public website project never gets the
two Neon Auth values and answers 404 on every admin address.

| Variable | Value |
|---|---|
| `SITE_PART` | `admin` (exactly; anything else is the public site) |
| `API_BASE_URL` | the Worker's address |
| `NEXT_PUBLIC_SITE_URL` | the public website's address, for the links back to it |
| `NEON_AUTH_BASE_URL` | the Auth URL |
| `NEON_AUTH_COOKIE_SECRET` | 32 or more random characters, for example from `openssl rand -base64 32` |

Set them for Production only, so preview deployments stay without sign-in. The trusted domain in step 1 is the admin
project's address. Redeploy after a change.

## 6. Check

1. Signed out, open `/admin`: it goes to `/login`.
2. Sign in with a Google account that is **not** on the list: "No access".
3. Sign in with your own: the control room opens.
4. Invite a second address, sign in with it, remove it, and reload: "No access".

## See it on this computer first

`npm run dev:admin`, then open http://localhost:3000/admin and pick a person. It needs no Google, Neon
or Cloudflare setting. Every number in it is made up, and a yellow bar says so. The script is `scripts/admin-demo.ts`;
the live site never loads it.

To sign in with your real Google account instead, run `npm run dev:admin -- --google`. People and the Neon Auth address
come from `data/private/admin-people.json`, which git ignores:
`{"neonAuthUrl": "<Auth URL>", "people": [{"email": "...", "role": "system_admin", "name": "..."}]}`.

## Let the admin area start runs

- **Run CWC ingest** works as soon as the admin API works. It uses the same login as the hourly run. Cloudflare stops
  background work about 30 seconds after the answer, so a very slow CWC day can cut a run short; the hourly run repeats it.
- **Run forecast** needs a GitHub token. The hourly job uses the same token to start the forecast and the [health check](operations/alerts.md) on time. The owner of the
  repository creates a fine-grained token for this one repository with only "Actions: read and write", then runs
  `npx wrangler secret put GITHUB_DISPATCH_TOKEN` in `apps/api` and sets `GITHUB_REPO = "owner/name"` under `[vars]` in
  `wrangler.toml`. Without both, the button is shown as not connected. When the token expires, all of these stop until a new one
  is set the same way; GitHub's own late schedules still run.
- Whoever presses a button is written to `ops.audit` and shows in the system log.

## What the admin SQL adds for watching the system

- `ops.run_step`: each step of an ingest or forecast run, with its time and intermediate results. Runs made before this
  revision have no steps. The ingest and the forecast keep working when the table does not exist yet.
- `ops.api_minute`: API requests counted per minute, route and status, kept about 30 days. No address, header or query is stored.
  Counting opens one extra database connection per API request, which keeps Neon awake while the site has visitors.
- The System page reloads itself every 15 seconds for 10 minutes while the tab is visible, then pauses.
