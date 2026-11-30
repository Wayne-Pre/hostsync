# HostSync — Agency plan (agent workspaces under an agency)

Status: **in progress** (updated as each part lands)

## Why this model

The product already gives one account = one portfolio = that account's properties
only. That isolation is tested and works. An agency does **not** need one shared
portfolio: each agent gets their own account and their own properties, and the
agency sits **above** those accounts.

```
agency                         the paying customer (one row)
  ├─ admin account             owns the agency, creates/oversees agents
  └─ agent accounts (owners)   one workspace each, created by the admin
        └─ portfolio           that agent's properties only
              ├─ properties / bookings / tasks
              ├─ statements / ledger        the agent's own money
              └─ team_member               that agent's cleaners
```

Deliberate decisions:

1. **No new account_role.** An agency admin and an agent are both `account_role = 'owner'`.
   The admin is the user named by `agency.admin_user_id`; an agent is an `owner`
   whose `app_user.agency_id` points at the agency. This keeps every existing
   `requirePortfolio()` path and all 175 current tests untouched.
2. **Isolation stays as it is.** Agent A still cannot see Agent B; foreign ids are 404.
3. **The agency sees a roll-up, not one ledger.** Totals are read-only aggregates
   across its agents' portfolios. Each agent's statements stay theirs.
4. **Properties belong to the agency in practice.** The admin can move a property
   between its agents; history that is already frozen cannot be rewritten.

## Non-goals (this plan)

- No agency-wide consolidated statement (roll-up only).
- No billing/subscription enforcement (the licence stays a commercial agreement).
- No RLS; scoping remains in the application layer.
- No agent-to-agent property sharing (one property, one workspace at a time).

## Parts

### Part 1 — Schema, agency core, API, tests

- Migration `017_agency.sql`
  - `agency (id, name, currency, admin_user_id unique, created_at, updated_at)`
  - `app_user.agency_id uuid references agency(id) on delete set null`
  - indexes: `app_user_agency_idx`, `agency_admin_idx`
  - constraint: a user cannot be their own agent (checked in code, not SQL)
- `src/agency.ts`
  - `createAgency(userId, name)` — caller becomes admin, no role change
  - `agencyForAdmin(userId)` — agency + roll-up, or null
  - `createAgent({ agencyId, name, email, password, portfolioName })`
    (creates `app_user` + `portfolio`, email unique, password hashed)
  - `listAgents(agencyId)` — name, email, portfolio, property count, open tasks, disabled
  - `setAgentActive(agencyId, agentId, active)` — disables the login and revokes sessions
  - `agencyOverview(agencyId)` — totals: properties, stays today, open tasks,
    draft statements, month revenue
- Routes
  - `POST /api/agency` (create; 409 if already admin of one)
  - `GET /api/agency` (roll-up; 404 if not an admin)
  - `POST /api/agency/agents`
  - `POST /api/agency/agents/:id/pause` · `resume`
  - every route checks `agency.admin_user_id = session.user.id` → 403 otherwise
- `GET /api/portfolio` also returns `agency: { id, name, isAdmin } | null`
- `/agency` exempted from the "must have a portfolio" page guard
- Test `test/41-agency-api.test.ts`: create agency, add two agents, isolation
  (agent A cannot read B's property), roll-up totals, non-admin 403,
  duplicate email 409, pause ends the agent session, resume restores it
- **Self-check: full gate**

### Part 2 — Agency screen

- `web/agency.tsx`
  - not an admin: "Create your agency" panel (name → `POST /api/agency`)
  - admin: header (agency name, totals), agents table (name, email, properties,
    open jobs, status), **Add agent** dialog (name, email, generated password,
    copy-for-WhatsApp text), pause/resume
  - empty state explains the model in one sentence
- `web/shell.tsx`: "Agency" link in the secondary sidebar group, shown only when
  `agency.isAdmin`; `PAGE_TITLE['/agency']`; mobile drawer link
- `web/app.tsx`: register `/agency`; `src/app.ts`: `APP_PAGES`
- `web/styles.css`: reuse `.roster*` / `.creds`; add `.agency-*` only if needed
- Test `test/42-ui-agency.test.ts`: owner creates an agency, adds an agent, the
  agent signs in and lands on `/dashboard` with an empty workspace
- **Self-check: full gate**

### Part 3 — Property transfer + shared cleaners

- `agencyTransferProperty({ agencyId, propertyId, toAgentUserId })`
  - both agents must belong to the agency; target portfolio resolved server-side
  - refuse if the property has any `approved`/`paid` statement (frozen money)
  - in one transaction: move `property.portfolio_id`, `transaction.portfolio_id`,
    `statement.portfolio_id` for `draft` rows only, `fee_override` follows the
    property; bookings and tasks follow via `property_id`
  - record an `agency_transfer` audit row
- `POST /api/agency/properties/:id/transfer`
- Shared cleaner pool: migration `018_shared_cleaners.sql`
  - drop `team_member.user_id` unique index; one cleaner may be on several rosters
  - `findWorkerMemberships(userId): WorkerMembership[]`
  - `/api/my-jobs` merges every roster the cleaner belongs to, tagging each job
    with its workspace name; `taskContext` resolves the portfolio that owns the task
  - `assertAssignedTo` checks the membership for that task's portfolio specifically
- Tests in `test/41` / extend `test/37`:
  - transfer moves the property and its draft history; refuses a paid statement
  - transfer to an agent outside the agency is 404
  - a cleaner on two rosters sees both sets of jobs and only their own on each
  - a cleaner cannot touch the other portfolio's jobs that are not assigned to them
- **Self-check: full gate**

### Part 4 — Demo, docs, deploy

- `scripts/seed-demo.ts`: agency `SmartEdge Property Group` with admin
  `agency@hostsync.app` / `Agency12345!`, two agents
  (`brian@hostsync.app` / `Agent12345!`, `grace@hostsync.app` / `Agent12345!`)
  each with 2–3 properties and stays; wipe/rebuild only these accounts
- `spec.md`: progress rows for Agency, Agent accounts, Transfer, Shared cleaners;
  update the gate counts
- `DEPLOY.md`: how to run an agency, demo credentials, transfer rule
- Full gate → commit → push → CI → Render → `verify:deploy`
- Live: create the demo agency through the API, screenshot the screen, verify
  agent isolation live
- **Self-check: full gate + live verification**

## Rules that must hold at every step

- A cleaner still cannot call any admin route (403 at the hook).
- An agent cannot read another agent's data even with a guessed id.
- Nobody but the agency admin can call `/api/agency/*` (403).
- Pausing disables the login and revokes live sessions.
- No frozen money is ever rewritten by a transfer.
- Every existing test (175 at the start) keeps passing.

## Progress

| Part | State |
|---|---|
| 1 — schema, core, API | **Done** — gate 181/181, 0 fail |
| 2 — agency screen | **Done** — targeted 3/3; full gate 183/184 (the one failure, T-38, passed standalone after a harness restart) |
| 3 — transfer, shared cleaners | **Done** — full gate 187/187, 0 fail |
| 4 — demo, docs, deploy | **Done** — full gate 188/188, CI green, live roll-up verified with 2 agents / 5 properties / 5 jobs; cleaner sees both workspaces |
