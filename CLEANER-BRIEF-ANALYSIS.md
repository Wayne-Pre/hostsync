# Turnly Ops / CleanOps brief — analysis against HostSync

**Date:** 2 December 2026
**Status:** Analysis only. No implementation, no code changed.
**Sources:** the property manager's brief supplied by the owner; `CLEANER-APP-REPORT.md`; the current HostSync code and live deployment.

---

## 1. Verdict

The brief is **mostly a description of things HostSync already does**, plus a handful of genuinely valuable additions. It is a good product spec, not a reason to rewrite the platform.

**Adopt:**
- Tight-turnover detection and the "next job / arrival countdown" framing
- A drill-down cleaner flow: Today → Job → Checklist → Photos → Review → Success
- Grouped checklist by room and **required photo slots by category**
- Property access codes and property-specific notes
- Issue/incident reporting from the cleaner to dispatch
- Dispatch board as a visual timeline with cleaner load visible on the same screen
- Per-integration health, last sync and "Sync Now"

**Reject / defer:**
- OAuth integrations with Hostaway / Hospitable / Guesty / Pacho — needs paid developer access and per-vendor credentials we don't have; our iCal feeds are the honest integration path today
- WebSockets for real-time board updates — Render free sleeps and long-lived sockets are fragile; focus/visibility refresh + short polling gets the same result far cheaper
- Firebase / Next.js / Vue / Zapier — a rewrite or a new paid dependency for zero product gain; we already have React + Fastify + Postgres working and audited

The brief's biggest contribution is **shape**: it turns a flat list of every job into a guided per-job flow and puts properties and cleaners on the same dispatch surface. That directly fixes the complaints from the earlier investigation ("start appears to do nothing", "my houses are here, cleaners are there").

---

## 2. Item-by-item mapping

| Brief item | HostSync today | Decision | Where it lands |
|---|---|---|---|
| Dashboard metric cards | KPIs exist; "turnovers in 48 h" is the closest, no tight-turnover or unassigned metric, no % complete | **Add** tight (< 4.5 h, configurable), unassigned and completion %; keep existing honest KPIs | Part 2 |
| Today's turnover table with status badges | Bookings + Operations board hold the data, but no single "today" table with checkout/check-in/cleaner/status | **Add** a Today table on `/dashboard` with tight badges and action menu | Part 2 |
| Integration health lights | Channel indicators exist but are read-only and show no last-sync or health | **Add** per-channel health, last-sync time and "Sync Now" | Part 4 |
| Dispatch summary widgets | No active-cleaner or avg-turnaround stat | **Add**, derived from existing task data; no new model | Part 2 |
| Visual Gantt dispatch board | Column board (UNASSIGNED / SCHEDULED / ON SITE / COMPLETE / NEEDS SOMEONE) | **Add a timeline view** alongside the columns; same data, different lens | Part 2 |
| Assign side panel with cleaner load | Assignee `<select>` on cards, no load indicator | **Add** side panel with per-cleaner active job count, from `/api/team/assignable` only | Part 2 + 3 |
| Job detail sidebar on the board | Proof & history dialog exists | **Extend** with access info, window calculation and assignment actions | Part 2 + 4 |
| OAuth PMS cards (Hostaway, Hospitable, Guesty, Pacho) | iCal feeds for Airbnb/Booking/Vrbo + manual stays; no OAuth | **Reject for now** — paid/p credentialled; keep iCal, make health honest | Deferred, P2/client-funded |
| Cleaner "Today" with next-job card | `/my-jobs` is one flat page with every job expanded | **Replace** with the guided flow; next-job card, tight badge, Directions, Call Dispatcher | Part 1 |
| Access codes + property notes on the job screen | Property has address/times/owner; no codes or notes | **Add** `access_code`, `lockbox_code`, `property_notes`, with copy buttons | Part 4 |
| Grouped checklist by room, progress bar | Flat checklist items with `position` only | **Add** category/room grouping and progress bar | Part 1 |
| Required photo slots (6 categories), retake, validation guard | One "Add photo" file input, optional caption | **Add** slot grid, per-slot camera upload/retake, gate completion until required slots filled | Part 1 |
| Report an Issue textbox + button | Task events exist (started, checks, photo) but no issue type | **Add** `POST /api/tasks/:id/issues`, shown on the manager board | Part 1 + 2 |
| Review screen with timing, confirmation checkbox, success screen | Done button on each card; no review step | **Add** review → confirmation → success; dispatch updated automatically | Part 1 |
| Real-time WebSockets | Full document loads; external 30-min calendar cron | **Reject for now** — use focus/visibility refresh + bounded polling | Deferred, P2 |
| React / Node / Postgres | Already React + Fastify + Postgres + esbuild + Playwright | **Keep** — no framework change | — |

---

## 3. What this changes in the cleaner plan

My earlier six-part plan stays, but Part 1 becomes a **proper guided flow** instead of patching the flat list, and a new Part 2 brings the dispatcher side up to the brief. Ordering is deliberate: cleaner UX first (the reported pain), then dispatch, then identity/trust.

### Part 1 — Cleaner app: guided flow and honest feedback
- `/my-jobs` → **Today**: greeting, date, jobs-today count, **next job** card (property, address, window, tight badge, arrival warning), **Start Job**, **Directions** (maps link from the property address), **Call Dispatcher** (portfolio business phone), collapsible later-today list.
- `/my-jobs/:id` → **Job & access**: property details, window calculation, access codes with one-tap copy, bulleted property notes, checklist progress `x of n`, photo progress `x of n required`, Start Cleaning Checklist, Call Dispatcher.
- `/my-jobs/:id/checklist` → progress bar, expandable room groups (Kitchen, Bathroom, Bedroom, Living Room, Final Check), strikethrough on tick, Save Progress, Continue to Photos.
- `/my-jobs/:id/photos` → photo slot grid (Kitchen, Bathroom, Bedroom, Living Room, Entrance, Final Overview), camera/retake, **completion blocked until required slots are filled**, plus the issue textbox and **Report an Issue** button.
- `/my-jobs/:id/review` → checklist/photo/access/notes summary, start and finish times, countdown to next check-in, required confirmation checkbox, **Complete Job**, then a success screen.
- Under the hood: per-action pending state, optimistic updates, background re-fetch, retry on failure, refresh on focus/visibility — all the defects from `CLEANER-APP-REPORT.md`.
- Zero-checklist jobs: Done enabled; for turnover jobs, required photos (not checklist count) gate completion, matching the brief.
- **Tests:** multi-job navigation, tight badge, checklist grouping, required-photo gate, issue report, review confirmation, success screen, failure retry, focus refresh.

### Part 2 — Dispatcher: today's work and visual board
- Dashboard: **Turnovers today / Tight turnovers / Unassigned / % completed** cards; today's turnover table (property, checkout, check-in, cleaner, status, tight badge, action menu).
- `/operations`: a **timeline view** of today's hours with property rows and colour-coded time blocks (Assigned / Unassigned / In Progress / Completed), alongside the existing column board; click a block → detail sidebar.
- Assign side panel listing available cleaners with their active job count; assign only from `/api/team/assignable`, never a paused member; backed by membership IDs (Part 3), not names.
- Dispatch summary: active cleaners, average turnaround time (both derived from existing `started_at`/`completed_at`).
- **Tests:** metric math, tight flag, timeline rendering, side-panel load counts, paused assignee refusal.

### Part 3 — Cleaners an agent can actually choose (structural fix)
- Agency-level cleaner directory with area, trust, availability; agent's own roster + agency pool in one picker; invite → accept; one login, many rosters.
- "Suggested cleaner" ranked by area match, trust, reliability and availability.
- Cleaner app "My agencies" screen with accept/decline invites.
- **Tests:** directory scoping, invite/accept, cross-agent reuse, refusal outside agency, suggestion ranking.

### Part 4 — Access data and integration health
- Property form/API: access code, lockbox code, property notes; shown in the cleaner job detail with copy buttons.
- Per-channel integration health cards: connected / sync issue, properties synced, last sync, **Sync Now** (calls the existing sync for that workspace), reconnect guidance. No OAuth claims.
- **Tests:** codes/notes round-trip, copy affordance, health states, Sync Now effect.

### Part 5 — Trust, PWA and photos
- Consent-based linking, no silent rebind or forced un-pause, scoped password reset, pause counts only active cleaner rosters.
- Real 192/512 icons, service worker, offline shell, install button; photo type/size errors and retry.
- **Tests:** cross-agency link refusal, consent, pause-by-role, manifest icons, service worker, oversized photo.

### Part 6 — Demo, docs, rollout
- Re-seed demo: both agents' rosters linked to the cleaner, checklist items and required photo slots on every job, dates around today (due today / tight / overdue / upcoming), access codes and notes, one reported issue.
- Update `PRODUCT.md`, `DEPLOY.md`, `spec.md`, `agency.md`, `CLEANER-APP-REPORT.md`.
- Per part: targeted self-check → full gate → commit → push → CI → deploy → live verification.

---

## 4. Conclusions

1. **The brief validates our architecture.** React + Node + Postgres + PWA is exactly what it asks for. No rewrite needed.
2. **Its strongest ideas are rare in our build:** tight turnovers, next-job framing, access codes, room-grouped checklists, required photo slots, issue reporting, review/confirmation, and a timeline dispatch view. All are achievable with our existing stack and free resources.
3. **Its technology suggestions are not binding.** OAuth PMS integrations, WebSockets, Firebase and Zapier would add cost and complexity without fixing the failures you actually reported. We can deliver the *behaviour* (health, last sync, sync now, near-real-time refresh) with what we already have.
4. **The guided cleaner flow is the single most important change.** A flat page with every job expanded is why actions feel ignored. The brief's step-by-step flow structurally fixes that.
5. **Parts 1 and 2 can start without any product decisions.** Part 3 still needs the six answers listed in `CLEANER-APP-REPORT.md` §5 (consent, self-registration, definition of "near", zero-checklist rule, transfer behaviour, password reset ownership). My recommendation: **invite + accept**, **no self-signup yet**, **areas/zones filter rather than GPS**, **photos gate completion**, **re-invite on transfer**, **self-service password reset for shared cleaners**.

If you agree with this analysis, I will start with **Part 1** — rebuild the cleaner app as the guided flow above — and self-check after each step, exactly as with P1.
