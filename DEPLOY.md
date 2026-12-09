# Going online on free tiers

Stack used here (all free at the time of writing, no card required):

| Piece | Free service | job |
|---|---|---|
| App | **Render** free web service (512 MB, sleeps after 15 min idle) | runs `node src/server.ts` |
| Database | **Neon** free Postgres (1 GB, scales to zero) | all application data |
| Email | **Resend** free (100 messages/day) | OTP and password-reset mail over HTTPS |
| CI | **GitHub Actions** | runs the full self-check before Render is allowed to deploy |
| Domain | your existing domain | CNAME subdomain to Render, managed TLS |

This is a demo/staging setup, not production: free services sleep and wake slowly, the database is capped at 1 GB, and there is no persistent disk or backup guarantee.

---

## 1. Neon (database)

1. Sign up at <https://neon.tech> and create a project.
2. Use PostgreSQL **16 or 17** and a region close to your users (Frankfurt / `eu-central-1` is a good default for Africa + Europe).
3. Name the database `hostsync`.
4. In the Neon SQL editor run once:
   ```sql
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   ```
   (The migrations also create it; doing it here avoids surprises.)
5. Copy the **pooled** connection string (the host contains `-pooler`). Add `?sslmode=require` if it is not already there. It looks like:
   ```
   postgres://USER:PASSWORD@ep-xxx-pooler.eu-central-1.aws.neon.tech/hostsync?sslmode=require
   ```
   Treat this as a password. Do not commit it.

## 2. Resend (email)

1. Sign up at <https://resend.com> and verify the domain you own.
2. Create an API key with "send email" permission.
3. Pick a sender address on the verified domain, e.g. `HostSync <hostsync@yourdomain.com>`.

Render free blocks outbound SMTP ports 25/465/587, which is why the app uses Resend's HTTPS API.

## 3. GitHub (source of truth)

The git repository root is the folder that contains `render.yaml`, `spec.md` and `hostsync/`.

```powershell
cd "C:\Users\cepha\OneDrive\Documents\Default Project"
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
git push -u origin main
```

`.github/workflows/selfcheck.yml` runs the entire gate in CI with a temporary Postgres 16 service. `render.yaml` sets `autoDeployTrigger: checksPass`, so a red build never reaches the live site.

## 4. Render (app)

1. Sign up at <https://render.com>.
2. **New → Web Service**, connect the GitHub repo. Render should detect `render.yaml` and offer to use it as a Blueprint (otherwise: *New → Blueprint* and select the repo).
3. When prompted for the secret environment variables, enter:
   - `DATABASE_URL` — the Neon pooled string from step 1
   - `MAIL_API_KEY` — the Resend key
   - `MAIL_FROM` — `HostSync <hostsync@yourdomain.com>`
4. Create the service. The build runs `npm ci && npm run build:web`; startup runs `node src/server.ts` with `RUN_MIGRATIONS=true`, so every migration is applied automatically on the first deploy and on every later one.
5. Watch the logs. A healthy start ends with `HostSync ready on http://0.0.0.0:10000`.

Render injects `PORT=10000`; the app already binds `0.0.0.0`.

## 5. Your subdomain

1. In the Render service: **Settings → Custom Domains → Add Custom Domain**, enter e.g. `hostsync.yourdomain.com`.
2. Render shows a CNAME target like `hostsync-xyz.onrender.com`. At your DNS provider add:
   ```
   Type   Name                     Value
   CNAME  hostsync.yourdomain.com  hostsync-xyz.onrender.com
   ```
3. Render issues a free TLS certificate automatically. Use `https://hostsync.yourdomain.com`.

Leave the `onrender.com` URL in place during setup — it is useful for debugging before DNS propagates.

## 5b. Who gets in — the owner console

`/admin` is the system owner's console. It shows live counts (accounts, verified emails, workspaces, properties, bookings, open jobs, posted revenue), the approval queue, and the door policy:

| Door | What it means |
| --- | --- |
| **Open** | Anyone can register and use the product immediately. Use this while testing. |
| **Approval** | People register and verify, but get no session until you approve them on `/admin`. |
| **Invite only** | Registration is refused unless the address is on the allowlist. |

There are three supported ways to become the owner, in order of convenience:

1. **Environment (persists across deploys).** Render → *Environment* → add
   `SUPERADMIN_EMAILS` = your verified email (comma-separated for several). On every boot the app promotes those accounts. This is the recommended setting for the live site.
2. **GitHub Actions.** *Actions → promote-superadmin → Run workflow* with your verified email. It uses the repository's `DATABASE_URL` secret, so nobody handles the connection string.
3. **Terminal, against your own database.**

   ```powershell
   $env:DATABASE_URL = 'postgresql://…'
   npm run promote:superadmin -- you@example.com
   ```

The account must exist and be verified first. Promotion is idempotent and never demotes anyone. The seeded demo owner (`demo@hostsync.app`) is promoted automatically by `npm run seed:demo`.

Only a superadmin can read `/api/admin/*`; every other account gets 403, and the `/admin` page redirects to `/dashboard`. The owner cannot be suspended from the console, and an account with `signup_status = 'pending'` is refused a session with `pending_approval`, so an unapproved account cannot use the product even if it has a verified email.

## 6. Editing and uploading changes

The reliable loop is **edit → self-check → commit → push**:

```powershell
cd "C:\Users\cepha\OneDrive\Documents\Default Project\hostsync"
node scripts/selfcheck.mjs
cd ..
git add -A
git commit -m "what changed"
git push
```

GitHub Actions re-runs the gate. Render only deploys when it passes. To undo a change:

- Quick: Render dashboard → **Deploys** → choose the last good deploy → **Rollback**.
- Permanent: `git revert <commit>` and push (preferred — history stays honest).

Schema changes are forward-only: add `db/migrations/016_....sql`, never edit an applied migration. The startup migration runner applies the new file on the next deploy.

## 7. Operational checks

```powershell
# verify a live deployment once the subdomain is up
BASE_URL=https://hostsync.yourdomain.com npm run verify:deploy

# local load + overlap-race test against the real HTTP server
cd hostsync
npm run stress

# reconcile the production database from this machine
$env:DATABASE_URL = "postgres://USER:PASSWORD@ep-xxx-pooler.../hostsync?sslmode=require"
npm run reconcile
```

`GET /api/financials/reconciliation` exposes the same report to a signed-in user.

## 8. Free-tier realities

- Render free sleeps after 15 minutes without traffic; the next request waits about a minute.
- Neon compute scales to zero after 5 minutes; the first query wakes it.
- Free-tier reality: Render sleeps after ~15 minutes idle. `.github/workflows/keep-warm.yml` pings the landing page every 10 minutes from a free GitHub runner, and `render.yaml` now sets `PG_POOL_MAX=10` instead of 3 — both cost nothing. The ping is best-effort (GitHub can delay scheduled jobs); upgrade the Render plan only when there is revenue. Calendar sync also has its own external cron (P0-4), which wakes the app independently.
- 1 GB database cap, 100 CU-hours/month, 5 GB egress.
- Resend free: 100 emails/day.
- No persistent disk: never write user uploads to the app filesystem.
- Data is real once you sign people up. The old Base44 content was demo data; this deployment starts empty.
- Marketing demo accounts (only these are touched by `npm run seed:demo`): owner `demo@hostsync.app` / `Demo12345!`, field worker `cleaner@hostsync.app` / `Cleaner12345!`, agency admin `agency@hostsync.app` / `Agency12345!`, agents `brian@hostsync.app` and `grace@hostsync.app` / `Agent12345!`. The worker sees jobs assigned to "Otieno Kefa" in both the owner's workspace and Brian's agency workspace at `/my-jobs`; the same screen can be added to a phone home screen via the web manifest. Every task step is stored with its actor and timestamp, and proof photos live in Postgres.
- Two-factor: Settings → "Two-factor authentication" → Set up 2FA. Add the shown secret to an authenticator app, enter the 6-digit code, then save the eight recovery codes (each works once). After that a password alone returns a 5-minute challenge token, not a session. Cleaner logins are deliberately not eligible. Email password reset already exists at `/forgot-password`.
- White-label: Settings → "Brand name in the sidebar", "Brand logo URL" (https image only) and "Accent colour" (`#rrggbb`). The shell picks these up on the next page load. The PWA manifest keeps the HostSync icon; branding applies inside the app.
- Proof photos are stored as decoded `bytea` in Postgres (migration 019), not base64 text; the phone downscales to 1200 px before upload and caps a photo at 1.4 MB (the decoded cap that fits under the 2 MiB JSON body limit after base64 expansion). Use JPG, PNG or WebP. An optional S3-compatible adapter (e.g. free Cloudflare R2) can be added later; it is not required for the product to work.
- The phone app is installable: `/manifest.webmanifest` declares 192/512 PNG icons and `/sw.js` caches only the app shell — never `/api/*` or `/auth/*` responses — so job data is always fresh. "Add to Home Screen" works in Chrome; iOS uses the Safari share sheet.
- Cleaner trust: an agent can see their roster plus their agency's shared cleaner pool (area, trust, reliability, current load) with an area filter. Adding a cleaner from the pool is an invitation the cleaner accepts on their phone; nobody is silently bound. A cleaner shared across workspaces resets their own password via `/forgot-password`; one agent cannot reset it for everyone. Pausing one roster leaves the other rosters working.
- How a real cleaner gets access: sign in as the owner, open **Team & access** (`/team`, sidebar link under the ten destinations), add the person to the roster with the role *cleaner*, then press **Give access** and set the email and password. Nothing is emailed: the screen offers the exact message to send on WhatsApp or SMS. **New password** replaces it (and ends their open sessions); **Pause** disables the login entirely until they are resumed. Cleaners never self-register, so the company owns every account. At an agency, **Link login** attaches an existing cleaner account to a second roster: one login, many agencies, and pausing one roster leaves the others working.
- On the deployed free instance the agency admin is `demo@hostsync.app` (created through the live API); the dedicated `agency@hostsync.app` / `Agency12345!` login is created by `npm run seed:demo` wherever the database URL is available. Both see the same roll-up.
- Agency model: an agency does not share one portfolio. Sign in as the admin and open **Agency** (`/agency`). Create the agency once (an existing owner is promoted; their own workspace is untouched), then add agents — each gets an ordinary owner account with their own portfolio, email and issued password. The admin sees only a read-only roll-up (agents, properties, stays today, open jobs, draft statements, month revenue) and cannot read an agent's money screens. Agents cannot reach `/api/agency/*` (403). The **Properties** panel moves a property to another agent: bookings, tasks, accounts and fee rules follow it, with no settled statement the ledger rows and draft statements follow it too. With an approved or paid statement the admin must confirm: the property and jobs move, the money history stays in the original agent's workspace, no settled number changes, and the decision is recorded in `agency_event`. The agency owns the client relationship, not the individual agent.
- Calendar links sync automatically at server startup (each wake of a free host) and every 30 minutes while awake; override with `CALENDAR_SYNC_MINUTES`. `npm run sync:calendars` runs one pass on demand. At scale, feeds are fetched in parallel batches of 8 (`SYNC_CONCURRENCY` is not yet exposed as an env var; the default is in `src/ics/sync.ts`). `.github/workflows/sync-schedule.yml` calls a secret-protected `POST /api/cron/sync` every 30 minutes from a free runner: set `CRON_SECRET` both as a Render env var and a GitHub repository secret, with the same value. This wakes the app even if the keep-warm ping was delayed.
- 200-property evidence: `npm run loadtest` builds a throwaway 200-property portfolio locally and times the main screens; measured numbers and their limits are in `LOADTEST.md`. Run it only against a development database — it creates and deletes its own owner.
- Agency signup: on the onboarding screen choose **I run an agency**. A verified signup creates the agency admin with no personal portfolio and lands on `/agency`; agents are then issued from there. An admin may still create their own workspace later if they manage properties directly.
- **Backups without paid storage:** `.github/workflows/backup.yml` runs `node scripts/backup.ts` every night at 02:17 UTC on a free GitHub-hosted runner, then keeps the gzipped `pg_dump` as an Actions artifact for 30 days. Add the Neon pooled connection string as the repository secret `DATABASE_URL` (the same value Render uses) and the workflow works with no paid add-on. Restore with `gunzip -c hostsync-YYYY-MM-DD.sql.gz | psql "$DATABASE_URL"` — test the restore on a scratch database before you need it for real. `node scripts/backup.ts` also runs locally with `DATABASE_URL` and an optional `PG_DUMP` path.
