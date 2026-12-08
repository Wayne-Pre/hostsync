# HostSync — Cleaner app investigation, findings and proposed rebuild

**Date:** 2 December 2026
**Status:** Investigation only. **No code, schema, tests or docs were changed.**
**Method:** read-only review of `web/myjobs.tsx`, `src/api.ts`, `src/tasks.ts`, `src/team.ts`, `src/operations.ts`, migrations 005/007/016/017/018, the demo seeder and all cleaner tests; plus live reproduction in a real browser against `https://hostsync.smartedge.agency` with `cleaner@hostsync.app` and `brian@hostsync.app`.

---

## 0. Executive summary

You are right on both counts.

1. **The app is broken in use.** Every cleaner action writes correctly to Postgres, but the screen does not give honest, in-place feedback. "Start" persists while the card still says *SCHEDULED / Start job* — or it reappears further down the board — so it feels ignored. Checkbox ticks persist while the counter still says `0/5`. Jobs whose checklist is complete still say *ON SITE*. A job with **zero** checklist items can never be finished in the cleaner UI. The History and proof panels show stale or wrong-job data. There is no retry on failure and no refresh when the phone wakes up.

2. **The structure is wrong for your use case.** A cleaner is just a row in each portfolio's `team_member` table; assignment is a **free-text name**, not an identity. There is no agency-level pool of cleaners, no "trusted" or "near me" attribute, and no way for an agent to discover and reuse a cleaner they already trust. An agent must create a roster row and link a login in their own workspace before anyone can work there. Worse, an agent can silently bind a cleaner from an unrelated agency into their roster and reset that cleaner's password, while the agency admin cannot provision cleaners into an agent's workspace at all.

The current design answers "company owns every cleaner login". It does **not** answer "I want to use the cleaners I trust or who are near my houses".

---

## 1. What I reproduced live (with the demo accounts)

| # | Action | What the database did | What the screen did |
|---|---|---|---|
| L1 | Clicked **Start job** on a scheduled job (twice) | Both jobs moved `scheduled → in_progress`, `started_at` written, `start` events appended | Card still showed `SCHEDULED / Start job` immediately afterwards; the list jumped so a different job occupied the position |
| L2 | Ticked one checklist box | `1/5` persisted with `done_at` and a `check_checked` event | Counter still showed `0/5` |
| L3 | Opened a job with `5/5 checks` | Status was still `in_progress` | Shown as `ON SITE` with a separate **Mark done** button — "still started while all tasks finished" |
| L4 | Clicked **Add photo** | — | Opens a raw file picker directly; no preview, no caption, no confirmation, no retry |
| L5 | Clicked **History** | — | No visible panel change in the live browser |
| L6 | Looked at the header | API returns `"Otieno Kefa, Otieno Kefa"` | Header literally prints the name twice |
| L7 | Looked at **To do** | Six jobs dated 20–30 Nov; today is 2 Dec | `DUE TODAY 0`, no "overdue" label or grouping — all six past-dated jobs sit in "To do" |
| L8 | Agent Brian → **Operations** | 3 jobs assigned to Otieno | Assignee picker offers only `Unassigned / Otieno Kefa`; **Mark done** is offered on `0/5` jobs; `DUE TODAY 0` |
| L9 | Agent Brian → **Team & access** | 1 roster member: Otieno Kefa | No way to find, invite or reuse another trusted/nearby cleaner |
| L10 | Fetched `/manifest.webmanifest` and `/sw.js` | Manifest 398 bytes, one JPEG icon; `/sw.js` → **404** | No offline shell, no install prompt, no 192/512 icons |

**Note on live data:** my clicks started two Brian demo jobs and ticked one demo checklist item. That is demo-only data; I can reset it with `seed:demo` when you green-light the work.

---

## 2. Findings — the cleaner app itself

### Blockers

**B1 — Start gives no in-place feedback and the card moves.**
`web/myjobs.tsx:201` flattens board columns in `unassigned → scheduled → on_site → complete` order (`src/operations.ts:111-116`, `src/tasks.ts:67-70`). Starting moves the card from the `scheduled` group into the later `on_site` group, both of which are shown under "To do", with no optimistic update, no scroll/focus retention and only a 4-second toast (`web/myjobs.tsx:145-156`, `web/toast.tsx:25`). Depending on timing the card either stays stale or a different job appears where you tapped. **This is the "click start, nothing changes, pushed to next job" report (L1).**

**B2 — Zero-checklist jobs can never be finished in the cleaner UI.**
`web/myjobs.tsx:266` defines `complete = checklistTotal > 0 && checklistDone === checklistTotal`; `:314-318` disables Done when `!complete` and renders `Finish 0 checks first`. Only turnover tasks get checklist rows (`src/tasks.ts:239-248`; seeder `:244-250`), but the server allows completing a task with zero open items (`src/tasks.ts:279-289`). Brian's five seeded agency jobs have **no** checklist items (`scripts/seed-demo.ts:457-466`), so they are permanently stuck at `ON SITE`.

### Major

**M1 — One global `busy` flag disables every control on every card** (`web/myjobs.tsx:115,146,159,175`, used at `:287,303,314,325,337`). A slow request on one job makes all other jobs untappable with no spinner or text — it looks exactly like "start did nothing".

**M2 — Uploading a second proof photo closes the panel.** `openProof()` is a toggle (`web/myjobs.tsx:130-133`) but is called unconditionally after a successful upload (`:184`). The panel disappears instead of refreshing, so the second photo looks lost.

**M3 — Proof/History state is global and never refreshed by actions.** `web/myjobs.tsx:130-143` sets `openJob` and loads photos/events into shared state with no clearing and no in-flight guard; `act()`/`tick()` (`:145-171`) re-fetch jobs but not proof. A failed fetch for job B leaves job A's photos displayed under B. New `start`/`check_checked`/`complete` events never appear (L5).

**M4 — API failure is a dead end.** One load on mount only (`web/myjobs.tsx:117-128`); no `visibilitychange`, `focus` or pull-to-refresh anywhere. On error the whole screen becomes a bare `<p role="alert">` with no retry button, although the message says "Sign in again if your session expired" (`:192-198`). Returning from the phone background shows indefinitely stale work.

**M5 — Reopen on the Done tab makes a job vanish.** Reopen sets status back to `scheduled` (`src/tasks.ts:276`) but `showDone` never changes (`web/myjobs.tsx:204,242-257,320-330`), so the job silently leaves the current tab.

**M6 — PWA is incomplete.** Manifest has one JPEG with `sizes: "any"` (`web/manifest.webmanifest:9-15`); no 192/512 PNG icons, no service worker (`scripts/build-web.mjs` copies none, `src/app.ts:345-350` serves only the manifest), no `beforeinstallprompt` or offline shell (L10).

### Minor / contributing

- **m1 — Completing all checks does not change status.** `setChecklistItem` (`src/tasks.ts:348-366`) never touches `task.status`; only `moveTask` does. Result: `5/5 checks` while the pill still reads `ON SITE` (L3).
- **m2 — Duplicate identity in the header.** `src/api.ts:974` joins all roster names into one string; the `workspaces` array at `:975-978` is never used by the UI (`web/myjobs.tsx:36-39`), so two rosters with the same name render "Otieno Kefa, Otieno Kefa" (L6).
- **m3 — Timezone and overdue.** Windows are formatted with a hard-coded `Africa/Nairobi` (`web/myjobs.tsx:63-74`) even though properties have their own timezone; `dueToday` is computed in UTC (`src/tasks.ts:51,76`). All past jobs sit in "To do" with `DUE TODAY 0` (L7).
- **m4 — Photo errors.** Decodability is checked but size/type feedback is absent; the file input is cleared immediately (`web/myjobs.tsx:338-341`); the domain cap of 2,000,000 decoded bytes (`src/tasks.ts:145-147`) conflicts with the 2 MB JSON body cap (`src/app.ts:108`) because base64 expands by ~33%, producing a generic 413 first; `web/client.ts:17-29` calls `JSON.parse` unguarded.
- **m5 — Unknown statuses** map to `SCHEDULED` but render no action button (`web/myjobs.tsx:271,298-330`).
- **m6 — Confirmation is transient.** The only positive feedback for Start is a toast that auto-hides after 4 seconds, announced *before* the re-fetch (`web/myjobs.tsx:149-150`).

### Test coverage gaps

`test/38-ui-cleaner.test.ts:87-141` is a **single-job happy path**. It does not cover multiple jobs (misses B1), zero-checklist jobs (misses B2), an already-open proof panel (M2), failure/401/403 responses (M4), Reopen switching tabs (M5), paused assignees, or refresh/focus. `test/37-cleaner-workflow.test.ts` covers the API lifecycle and two-workspace merge but uses the **same roster name in both workspaces**, hiding the identity problem. No test asserts PWA icons, service worker or installability.

---

## 3. Findings — structure, identity and trust (your main complaint)

**F1 — A cleaner is a per-portfolio roster row, not a shared resource.**
`db/migrations/007_team.sql:7-19` gives `team_member` only `portfolio_id, name, role, phone, hourly_rate_cents, reliability_pct, active`. There is no area, proximity, trust, skill, availability or agency-level pool. `app_user.agency_id` exists (`017_agency.sql:22-26`) but `createWorkerAccount` never sets it (`src/team.ts:205-210`), and agency queries filter `account_role='owner'` only (`src/agency.ts:189-191`). **"Cleaners I trust / cleaners near me" is not representable.**

**F2 — Assignment is a free-text name.** `task.assignee text` (`005_dashboard.sql:14-16`) with no FK. `assignTask` checks `team_member.name` (`src/tasks.ts:317-333`); `assertAssignedTo` compares exact strings (`src/tasks.ts:36-41`); `listMyJobs` filters by `assignee !== membership.name` (`src/tasks.ts:50-65`). Different names for the same person ("Otieno" vs "Otieno Kefa") make the job invisible and 403 on start; renaming a roster member silently revokes access; a property transfer moves the task but not the cleaner's membership (`src/agency.ts:442-457`).

**F14 — The board can assign paused cleaners.** `web/operations.tsx:126-132,302-321` loads `/api/team` (all members) and renders every member, while the correct `/api/team/assignable` (`src/api.ts:1074-1077`) is unused. `assignTask` doesn't check `active` (`src/tasks.ts:325-333`). Result: `NEEDS SOMEONE`, no job for the cleaner (L8).

**F15 — Cross-agent reuse requires manual replica work.** There is no endpoint listing cleaners of other agents or of the agency (`src/api.ts:1142-1196`). Even a linked login only works for jobs whose `assignee` exactly matches the local roster name.

**F16 — Linking is unrestricted.** `POST /api/team/:id/worker-link` uses only `requirePortfolio()` (`src/api.ts:1107-1116`), and `src/team.ts:232-238` accepts any `account_role='cleaner'` email with no agency, ownership, invitation or consent check, overwrites `user_id`, and unconditionally sets `disabled=false` (`:250`). An ordinary agent can bind a cleaner from an unrelated agency. Conversely the **agency admin cannot provision cleaners into an agent's workspace**, because `requirePortfolio()` resolves the admin's own portfolio.

**F17/F18 — Rebinding and password reset are global.** `createWorkerAccount` never checks an existing `user_id` (`src/team.ts:190-219`); the API can silently rebind it. Any owner with a roster row can reset a shared cleaner's password and revoke **all** sessions (`src/api.ts:1119-1128`, `src/team.ts:258-282`), so one agent can lock the cleaner out of every agency.

**F19 — Pause is correctly scoped per roster** (`src/team.ts:284-314`, tested at `test/37:361-372`) — this part works. But the "last active roster" count includes any active `team_member` row, not just cleaner rows (`src/team.ts:302-303`), so a still-active manager row can mask a pause (F20); and linking reverses another agency's pause (F21).

**Seeder consequence.** Brian's and Grace's rosters both contain a row named `Otieno Kefa`, but only Brian's is linked to the login (`scripts/seed-demo.ts:413-417,471-476`). Grace's two jobs are invisible to the demo cleaner. Brian's jobs have no checklist items — the exact stuck state you saw. The demo test only asserts `>= 12` jobs (`test/36-demo-seed.test.ts:81-97`), so none of this is caught.

### What genuinely works

- Cleaner page guard and API allowlist (`src/app.ts:300-311`; `src/api.ts:373-399`).
- Assignment enforcement for every mutation (`src/tasks.ts:32-43`); cross-workspace tampering refused.
- Start/complete/reopen, checklist ticks, proof photos and the audit trail all persist correctly with actor and timestamp (`src/tasks.ts:89-158,268-309,348-366`).
- Multi-workspace merge and per-roster pause when another active roster exists (`src/tasks.ts:50-81`; `test/37:274-378`).
- Agency isolation, roll-up, agent pause/resume and transfer rules (`src/agency.ts`; `test/41`).
- The single-job phone happy path at 390 px passes (`test/38`).

So the foundations are sound. **The problems are in feedback, state, identity and the access model — not in the ledger or isolation.**

---

## 4. Proposed solution, in parts

Each part ends with a targeted self-check, then a full gate (currently 198 tests), commit, push, CI green, Render deploy and live verification. Test counts will rise as new cases are added.

### Part 1 — Make the cleaner screen honest and usable (blockers first)

- Replace the global `busy` flag with a per-card pending state; show a spinner/label on the tapped card only (M1).
- Optimistic status/progress update on Start and checkbox tick; re-fetch silently in the background; keep the card in place, preserve scroll and focus; add a persistent on-card "Started at …" and "Ready for done" state instead of a transient toast (B1, m1, m6).
- Enable **Mark done** when `checklistTotal === 0`; never show `Finish 0 checks first` (B2, F10).
- Fix proof/History: per-job state, clear on switch, keep the panel open and refresh it after upload, serialize with the card's pending state (M2, M3, m7).
- Reopen from the Done tab switches to "To do" and scrolls to the card (M5).
- Error state becomes a real retry + "sign in again" screen; refresh on `focus`/`visibilitychange` (M4).
- Show overdue jobs in their own group with a red "Overdue · due 30 Nov" label (L7).
- **Tests:** multi-job start, zero-checklist done, panel refresh on second photo, API failure retry, reopen tab switch, per-card busy, overdue grouping.

### Part 2 — Identity, workspaces and correct job windows

- Dedupe the worker name; render the `workspaces` array as a "My workspaces" switcher/filter with per-card workspace labels (m2, F7). Group jobs by workspace so an agent's houses and the cleaner's work are visibly connected.
- Use each property's timezone for window labels; compute `dueToday`/overdue in that timezone (m3).
- Replace free-text `task.assignee` with an **assignee membership id** (new `task.assignee_membership_id uuid`, backfilled from the matching roster row; keep the name for display). Use it in `listMyJobs`, `assertAssignedTo` and `assignTask`, so renaming a cleaner never revokes work and different names cannot hide jobs (F2).
- Fix `taskContext` for accounts owning multiple portfolios and return 404 for unknown task ids (F4).
- Board assignee picker must use `/api/team/assignable`; refuse assignment to paused members (F14).
- **Tests:** same person with different roster names, rename, transfer preserving access, timezone, overdue, paused assignee refusal.

### Part 3 — The structural fix: cleaners an agent can actually choose

This is the part that answers "my houses are here, my cleaners are elsewhere; I want to use the ones I trust or who are near".

- Add an **agency-level cleaner directory**: `agency_worker (agency_id, user_id, home_area, service_areas, skills, trust_flag, available, joined_at)`. Seeded from existing rosters; agencies and independent owners both get a pool.
- Add area/zone, "trusted" and availability fields to the roster row so an agent can filter candidates by area ("near me") and by trust/reliability.
- **Agent flow:** Operations → "Assign" → "Find a cleaner" shows the agent's own roster **plus** the agency pool with area/trust/rating/availability, then "Invite to my team". The cleaner receives an invite and accepts once; one login, many rosters, no duplicate accounts.
- **Agency admin flow:** can add a cleaner to the agency pool and provision them into an agent's workspace, which the current code cannot do (F16).
- **Cleaner app:** a "My agencies" screen from the `workspaces` array, with per-workspace job lists and the ability to accept/decline an agent's invite.
- "Suggested cleaner" on the board: rank by area match, trust, reliability and current availability; the agent always confirms — no auto-assignment.
- **Tests:** agency-scoped directory listing, invite/accept, reuse inside one agency, refusal outside the agency, area/trust filter, agency-admin provisioning, no self-registration.

### Part 4 — Trust and safety around shared logins

- `worker-link` requires an invite/consent and same-agency membership; never silently rebind an existing `user_id`, never force `disabled = false` (F16, F17, F21).
- Password reset: an agent may reset only a cleaner who works **exclusively** for them; a shared cleaner uses self-service email reset. No agent can lock a cleaner out of other agencies (F18, F22).
- Pause counts only active **cleaner** memberships (F20); relinking a row that already has a login must warn and require explicit confirmation.
- **Tests:** cross-agency link refusal, consent required, no silent rebind, pause count by role, shared-cleaner reset refusal.

### Part 5 — Phone/PWA and photos

- Real 192/512 PNG icons, service worker registration and an offline shell for `/my-jobs` plus cached jobs, `beforeinstallprompt` install button (L10, M6).
- Photo: explicit type/size message, keep the selected file for retry, align the decode cap with the body limit (or raise the body cap), guard `JSON.parse` in `web/client.ts` (m4, F12).
- **Tests:** manifest icons, service worker served, offline render, oversized/HEIC photo message.

### Part 6 — Demo data, docs and rollout

- Re-seed the demo with: linked cleaners in **both** agents' rosters, checklist items on every job, distinct sensible roster names, jobs dated around today (some due today, some overdue, some upcoming), and a couple of pool cleaners with area/trust values. This requires wiping/recreating the demo accounts only — I will ask before running it against the live DB.
- Update `PRODUCT.md`, `DEPLOY.md`, `spec.md`, `agency.md` for the new model and higher test counts.
- After each part: targeted check → full gate → commit → push → CI → deploy → live verification with the demo logins.

---

## 5. Decisions I need from you before Part 3

1. **Consent:** should an agent's invite require the cleaner to accept, or may the agent/agency add them silently? (I recommend invite + one-time accept.)
2. **Self-registration:** do we keep "the company owns every cleaner login", or allow cleaners to create a profile they can be invited from? (Current design forbids self-signup; worth revisiting for "cleaners near me".)
3. **"Near me":** free-text areas/zones with a filter (free, simple) or real map/GPS proximity (needs location permission and more work)?
4. **Zero-checklist jobs:** allow immediate Done, or require at least one proof photo before Done?
5. **Shared cleaners:** should a property transfer automatically share the cleaner with the receiving agent, or must they be invited again?
6. **Password reset:** keep it agent-only, or move shared cleaners to self-service email reset?

Parts 1 and 2 do not depend on these answers and can start immediately. Parts 3 and 4 need the decisions above.

---

## 6. What I did not do

- No source, migration, test or documentation file was changed.
- No git commit, push or deploy was made.
- No schema or live configuration was touched.
- The only live side effects were two demo jobs started and one demo checklist item ticked during reproduction, as noted in section 1.
