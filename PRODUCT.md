# HostSync — Product Guide

**Live:** https://hostsync.smartedge.agency

## 1. What it is

HostSync is a complete rebuild of the Base44 property-management SaaS as our own product. It runs a short-stay (Airbnb/Booking/Vrbo/direct) portfolio from one system: bookings, cleaning operations, guest messages, reviews, owner money, and field workers — with a separate layer for agencies managing many agents.

It is a **web platform with a phone-friendly field-worker screen**, not a native app. Its design is a faithful clone of the observed Base44 behaviour — the editorial cream/ink/gold theme, the editorial typography, the honest empty states — but with the Base44 badge and SDK removed.

Built on: Node 26 native TypeScript, Fastify, PostgreSQL (Neon), React, Playwright tests, esbuild, GitHub Actions. Money is always integer cents.

**Scale evidence:** a 200-property / 400-stay / 400-job load check measured dashboard 171 ms p95, all other main screens ≤27 ms p95 (`LOADTEST.md`).

## 2. Who uses it

| Role | What they get |
|---|---|
| **Independent manager** | One account, one portfolio, their own properties and money |
| **Agency admin** | Creates agent accounts, sees a read-only roll-up, can move properties, cannot read an agent's money screens |
| **Agent** | An ordinary owner account with their own portfolio — they cannot see any other agent's data |
| **Cleaner / field worker** | A phone login showing only jobs assigned to them; no access to money or other properties |

One account = one portfolio. An agency does not share a portfolio; it sits above separate agent workspaces.

## 3. What it includes

### Accounts and security
- Signup, email verification code, login, password reset by email.
- Onboarding asks **"I manage properties"** or **"I run an agency"**.
- 2FA (TOTP authenticator + 8 single-use recovery codes) for office accounts. Cleaners stay password-only.
- Hashed session tokens and one-time codes, login rate limits, disabled accounts, pause/resume.
- Every screen guarded at the HTTP layer before any markup is sent.

### Portfolio and settings
- Portfolio name, currency, timezone, management fee, business name and phone.
- White-label: own sidebar name, https logo URL, and hex accent colour applied by the shell.
- Channel checkboxes are **read-only indicators** that flip only when real setup exists (calendar feed, manual stay, saved WhatsApp number).

### Properties and calendars
- Add/archive properties with rates, fees, capacity, owner details, bank account and photos.
- iCal calendar links (Airbnb/Booking.com/Vrbo) plus manual stays.
- Automatic sync at server startup, every 30 minutes, and from a free external cron every 30 minutes; feeds fetch in bounded parallel batches.
- Postgres exclusion constraint makes double-booking impossible at the database level.

### Bookings and calendar view
- Bookings with price snapshot, channel, commission, payment status and guest details.
- 30/90-day calendar grid with overlapping-stay warnings and a booking detail sheet.
- Confirm/cancel and mark paid; every actor recorded.

### Operations board
- A confirmed arrival creates its own turnover task with a five-item checklist.
- Columns: UNASSIGNED, SCHEDULED, ON SITE, COMPLETE, NEEDS SOMEONE.
- Manager dialog to add a task, assign an assignee, and read **Proof & history** (photos plus a named, timestamped event trail).

### Team and access
- Roster with roles, rates, reliability and phone numbers.
- "Give access" creates a field-worker login with a generated password and a ready-to-send WhatsApp/SMS message.
- "New password" replaces it and ends old sessions; "Pause" switches the login off.
- "Link login" attaches an existing cleaner to a second agency's roster — one login, many agencies.

### Agency layer
- `/agency`: create agency once, add agents, each gets an empty workspace.
- Read-only roll-up: agents, properties, stays today, open jobs, draft statements, month revenue.
- Properties panel moves a property between agents. Bookings and jobs follow it. With settled statements it asks for explicit confirmation; the money history stays with the original agent and the decision is recorded in the audit trail.
- Cleaners are shared across agent rosters; pausing one roster does not end the login while another is active.

### Guest inbox and reviews
- Conversation threads by channel, email/WhatsApp replies with honest delivery states.
- Review requests, automatic request timing, rating KPIs and replies.

### Money
- Integer cents, append-only ledger with reversal entries, no edits or deletes of posted facts.
- Property accounts, expenses, transaction feed with filters and recorded actors.
- Owner statements draft → approved → paid; approval freezes the detail, payment seals it.
- Reconciliation report with zero-drift check, effective-dated fee history, payout run.

### Field-worker screen
- `/my-jobs`: only assigned jobs, start → checklist → proof photo → done.
- Each job names its workspace when a cleaner works for several agencies.
- PWA manifest: "Add to Home Screen" opens it like an app; camera works for proof photos.
- Photos are downscaled in the phone and stored as decoded bytes, not base64 text.

### Platform operations
- GitHub Actions: self-check on every push, nightly gzipped `pg_dump` backup (30-day artifacts), keep-warm ping every 10 minutes, calendar cron every 30 minutes.
- `DEPLOY.md` holds all deployment and secret setup; `LOADTEST.md` holds measured performance; `agency.md` and `spec.md` hold the build plans and progress.

## 4. How to use it

### Independent manager
1. Register → enter the emailed code → onboarding: **I manage properties**.
2. Add a property, then add an iCal feed or log a manual stay.
3. Open **Bookings** to confirm stays — each confirmation creates a turnover job.
4. Open **Operations** to assign cleaners, watch progress, and read proof/history.
5. Open **Team & access** to add people and give them phone logins.
6. Open **Financials / Payouts** to post expenses, generate statements, approve and pay.
7. Open **Settings** for fees, timezone, channels, reviews, branding and 2FA.

### Agency admin
1. Register → onboarding: **I run an agency**.
2. Open **Agency** → **Add agent** → choose their email and password.
3. Send them the ready-made WhatsApp message. Each agent signs in and loads their own properties.
4. Watch the roll-up. When an agent leaves, use **Properties → Move to…** to transfer a property to another agent.

### Agent
Sign in with the account your agency issued. You see only your own properties, bookings, jobs and statements.

### Cleaner
Open `/login` on a phone → sign in → land on `/my-jobs`. Start a job, tick the checklist, take a proof photo, mark Done. Add the page to your home screen from the browser menu.

## 5. Demo logins (live)

| Role | Email | Password |
|---|---|---|
| Owner / live agency admin / **system owner** | `demo@hostsync.app` | `Demo12345!` |
| Agent | `brian@hostsync.app`, `grace@hostsync.app` | `Agent12345!` |
| Cleaner | `cleaner@hostsync.app` | `Cleaner12345!` |
| Seeded agency admin (where `seed:demo` runs with a DB URL) | `agency@hostsync.app` | `Agency12345!` |

## 5b. The system owner console (`/admin`)

`demo@hostsync.app` is promoted on every boot by `SUPERADMIN_EMAILS` (default `demo@hostsync.app` in `render.yaml`), so signing in and opening `/admin` works without touching the database. The console shows:

- **Live totals** — accounts, verified emails, accounts waiting for approval, workspaces, properties, stays, open jobs, cleaner logins, posted revenue.
- **The door** — `Open` (anyone can join), `Approval` (register and verify, but no session until you approve) or `Invite only` (allowlist required), plus the allowlist itself.
- **The approval queue** — approve or reject each pending account.
- **Every account** — role, verification, workspaces, joined date; suspend or restore anyone except the owner.

To make a different email the owner, set `SUPERADMIN_EMAILS=you@example.com` in Render (comma-separated), run the *promote-superadmin* GitHub workflow, or `npm run promote:superadmin -- you@example.com` against your own database. The account must exist and be verified first.

## 5c. Demo data never mixes with real data

The seeded showcase (the demo owner, the agency and its agents, the field-worker login) is flagged `is_demo` at the account, workspace and agency level. Consequences:

- **Every number on `/admin` is real-only** — accounts, verified emails, pending approvals, workspaces, properties, stays, open jobs, cleaners, statements and posted revenue. The demo totals are shown separately in one small note, and the demo accounts are hidden from the accounts table until you press *Show demo accounts*.
- **Real signups** are counted the moment they register; a demo stay can never inflate a live revenue figure.
- **A demo workspace is labelled** “Demo workspace” in the app header, so nobody mistakes the showcase for their own operation.
- The flag defaults to `false`, so every real account and workspace — including everything that existed before this change — stays real unless it is one of the seeded demo addresses.

The showcase remains available for demonstrating the product, but it is invisible to the real numbers and clearly labelled wherever it appears.

## 6. How it operates under the hood

- **Request flow:** browser → server page guard → session cookie check → API hook (cleaners refused on every admin route) → `requirePortfolio()` resolves the workspace by owner → every query filters by `portfolio_id`. Foreign IDs return 404 so existence never leaks.
- **Agency isolation:** admin identity comes from `agency.admin_user_id`; agents are ordinary owners linked by `app_user.agency_id`. No new role was needed, so the existing isolation stayed untouched.
- **Money invariant:** the ledger is append-only. Corrections are reversing entries pointing at the row they cancel. A database trigger forbids UPDATE/DELETE except during explicit account erasure.
- **Statements:** derived from the current ledger while draft, frozen with line detail on approval, sealed on payment.
- **Audit:** task events, agency events, booking confirmation/cancellation actors, ledger `created_by`, statement approver/payer.
- **Backups:** free GitHub runner runs `pg_dump`, gzips it, keeps 30 days as an artifact; restore with `gunzip -c … | psql "$DATABASE_URL"`.
- **Availability:** Render free sleeps; a free 10-minute ping keeps it warm, and an external cron wakes it for sync. A paid instance is only needed for a guaranteed always-on SLA.

## 7. What it deliberately does not include

- Nightly PITR on Neon (free backups are via GitHub artifacts).
- Offline mode, push notifications, GPS clock-in, payroll, native app-store app.
- Airbnb/Booking/Vrbo OAuth — iCal feeds are the real integration path.
- Postgres RLS (scoping is application-level), seat-based billing, agency-wide consolidated statements, cross-agency property sharing.

## 8. Verification

- `node scripts/selfcheck.mjs` → **198 tests, 198 pass, 0 fail**.
- CI green, live `DEPLOYMENT VERIFIED`, live agency roll-up and cleaner dual-workspace verified.
- Full build history and part-by-part progress live in `spec.md`, `agency.md`, `LOADTEST.md`, `DEPLOY.md`.
