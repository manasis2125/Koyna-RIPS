# Admin area: setup

Steps only the project owner can do. Nothing here goes into the repository: no password, secret, connection string or
admin email. Do the steps in order; the admin area stays closed until the last one.

Until then: `/admin` redirects to `/login`, `/login` says that sign-in is not set up, and `/api/v1/admin` answers 404.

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

1. Number the pending SQL as revision 0011 (`packages/db/migrations/pending/README.md`). It needs 0009 and 0010 first.
2. Apply it to a Neon test branch and run `packages/db/tests/test_schema.py`, then take a backup branch and migrate
   production.
3. In the Neon SQL editor, with your own password and email:

   ```sql
   create role rifs_admin_api_worker login password '<your password>' in role rifs_admin_api;
   insert into ops.admin_user (email, invited_by) values (lower('<your Google email>'), 'operator');
   ```

## 4. Cloudflare Worker

1. Hyperdrive → create a config `koyna-admin` with the `rifs_admin_api_worker` login and the direct (not pooled)
   host, with **caching off**.
2. `apps/api/wrangler.toml`: fill in the commented `HD_ADMIN` block with the config's id, and add
   `NEON_AUTH_BASE_URL = "<Auth URL>"` under `[vars]`. Neither is a secret.
3. Deploy the Worker. `GET /api/v1/admin/me` must now answer 401 instead of 404.

## 5. Vercel (web project)

| Variable | Value |
|---|---|
| `NEON_AUTH_BASE_URL` | the Auth URL |
| `NEON_AUTH_COOKIE_SECRET` | 32 or more random characters, for example from `openssl rand -base64 32` |

`API_BASE_URL` is already set. Keep all three server-only (no `NEXT_PUBLIC_`). Redeploy.

## 6. Check

1. Signed out, open `/admin`: it goes to `/login`.
2. Sign in with a Google account that is **not** on the list: "No access".
3. Sign in with your own: the control room opens.
4. Invite a second address, sign in with it, remove it, and reload: "No access".
