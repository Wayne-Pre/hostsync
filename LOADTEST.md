# 200-property load check

Run locally (never against production): `npm run loadtest`. It creates a throwaway owner with **200 properties, 400 stays and 400 tasks**, times the main screens, and deletes the owner afterwards. No paid service is involved; this ran against local Postgres 16 on the development machine.

## Measured (30 Nov 2026, 5 runs per endpoint, warm database)

| Endpoint | p50 | p95 | Response |
|---|---:|---:|---:|
| `/api/properties?days=30` | 26 ms | 27 ms | 113 KB |
| `/api/calendar?days=30` | 23 ms | 27 ms | 438 KB |
| `/api/financials` | 11 ms | 11 ms | 0.4 KB |
| `/api/tasks` | 22 ms | 24 ms | 205 KB |
| `/api/bookings?limit=200` | 12 ms | 14 ms | 97 KB |
| `/api/dashboard` | 158 ms | 171 ms | 80 KB |

All returned **200**. Database verification after seeding: 200 properties, 400 bookings, 400 tasks.

## What this says

- 200 properties is comfortably within the data model's ability to serve screens — the slowest screen is the dashboard at ~170 ms p95, and that is doing several aggregates at once.
- The largest payload is the 30-day calendar at ~438 KB; still fine, but a 90-day range would be ~1 MB and is the first place to add server-side paging if a client pushes it that far.
- `/api/bookings` is cursor-paged (50–200 per page), so growth there does not change the response size.

## What this does not say

- Requests were made in-process with `app.inject`, so there is no network, TLS or Render cold-start latency. These are server-side numbers, not user-perceived latency.
- One user was active at a time. The 20–40 concurrent agent scenario still needs a real multi-user run once there is a staging instance with always-on hosting.
- The calendar sync path was measured separately: feeds now fetch in bounded batches of 8 and the whole pass is driven by a free external cron (`sync-schedule.yml`).

**Conclusion:** properties, data volume and screen queries are not the bottleneck for a 200-property agency. The remaining scale risks are concurrency/connection limits, host sleep, backups and photo storage — the first three now have free-tier mitigations.
