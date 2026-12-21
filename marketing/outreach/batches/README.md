# Opener batches — which leads go to which opener

**Short answer:** batching by opener is right, but treat **100 as the ceiling, not a quota**, and
run **one opener per wave** so the reply rate you log means something. Only the openers whose facts
are in the sheet can be batched directly. The rest are either "verify first" or opportunistic.

Rebuild with `node marketing/outreach/make-batches.mjs` (reads `../leads/MASTER-leads.csv`, rewrites
these CSVs and `batches.xlsx`).

---

## The waves

| Wave | File | Opener | Leads | Count | Ready? |
|---|---|---|---|---|---|
| **1** | `batch-01-opener-1-turnover.csv` | **1 — Turnover question** | Tier A, "Airbnb" in the name + area visible in the row/name | **100** | **Send now** — no lookup needed |
| **2** | `batch-02-opener-2-double-booking.csv` | **2 — Double booking** | Tier A, remaining agency/portfolio-looking (homes, suites, apartments, agency, management, hosts) | **78** | **Verify first** (30 sec each on `verified_url`) |
| **3** | `batch-03-opener-3-owner-statement.csv` | **3 — Owner statement** | Tier B: property management, letting agents, property consultants, real-estate agencies | **100** | **Send now** (10 more in reserve) |
| **4** | `batch-04-opener-7-channel-partner.csv` | **7 — Channel partner** | Tier B: cleaners, laundry, linen suppliers, building maintenance | **65** | **Send now** — all the partners in the list |
| **5** | `batch-05-opener-10-founder-card.csv` | **10 — Founder Card** | Tier B: estate agents and realtors | **100** | **Send now** (drop the units clause if no number is visible) |
| **6** | `batch-06-tier-a-leftover.csv` | **1 variant / 4 — check first** | Tier A holiday homes, cottages, B&Bs not in waves 1–2 | **69** | Look up area/channel first |

Each batch CSV has the original lead columns plus `batch`, `opener` and `fill_note` — read the
`fill_note` before sending. `batches.xlsx` has the same six sheets.

---

## Why this order

- **Wave 1 first.** It is the only batch that needs zero extra research: the name says Airbnb, the
  area is in the row or the name, and Opener 1 asks for nothing else. It is also the purest Tier A
  batch, so it should give the fastest read on whether the whole angle works.
- **Wave 2 next, but verify.** Opener 2 says *"I saw [Agency] lists [number] places in [area] on
  [Airbnb + Booking.com]"*. The sheet does not contain `[number]` or the channels — so open
  `verified_url` for 30 seconds per row:
  - 2+ channels confirmed → send **Opener 2** with the real number.
  - 3+ units on one channel → use **Opener 5** (growing portfolio).
  - Neither visible → use **Opener 1** (drop "on Airbnb" unless the listing confirms it).
  - Never guess the number. If the row still can't be filled, skip it.
- **Wave 3 is the other ready-to-send batch.** Property managers, letting agents and consultants all
  send owner statements; Opener 3 needs only the business name. 110 exist, 100 are in the batch.
- **Wave 4 is all 65 channel partners.** Not 100 — there are only 65 cleaners/laundry/linen/maintenance
  firms in the list, and padding with wrong-fit estate agents would break the script. The 11 furniture
  suppliers are held back because Opener 7's "the job still comes to you" line doesn't fit them
  without a wording tweak.
- **Wave 5 is the hardest audience.** Estate agents and realtors (187 in the list) are one step
  removed from short-lets, so the Founder Card trades the pitch for an honest question. If the
  listing shows no unit count, drop "manages [number] units in [area]" and write "Saw [Agency] in
  [area]" — one question, no invented facts. (If you'd rather test Opener 3 on this group, swap it
  in; the batch stays the same.)
- **Wave 6 is the leftover Tier A (69).** 36 have an area in the row; 33 need `verified_url` opened
  to find the area. Use Opener 1 without "on Airbnb" unless you confirm the channel, or Opener 4 if
  the listing just went live.

## Openers that do NOT get a 100-lead batch

| Opener | Why not a batch | When to use it |
|---|---|---|
| **4 — New listing** | Needs a listing that just went live — not in the sheet | When you see a new listing on Airbnb/Instagram during daily list work |
| **5 — Growing portfolio** | Needs `[number]` of units — not in the sheet | When a listing/host profile shows 3+ units (or as the fallback in Wave 2) |
| **6 — Referral / reception** | Situational — depends on who answers | When a number reaches a shared office/reception or a reply says "wrong person" |
| **8 — Instagram story reply** | Different channel; no handles in the lead sheet | Daily 15-minute Instagram routine (`targeting.md`) — reply to stories, not cold DMs |
| **9 — LinkedIn DM** | Different channel; use the warm targets | `marketing/linkedin/targets.md` — after an accepted invite, max 3 messages |

## Leftovers (not in batches yet)

- **87 estate agents/realtors** — next batch after Wave 5 (same Founder Card or Opener 3).
- **98 other Tier B** — 30 hotels, 20 short-let agencies, 9 apartment rentals, 8 blank, 11 furniture
  suppliers, 20 misc. Sort after Wave 4/5.
- **388 Tier C** — hotels (164) and tour operators (181) are adjacent, not core ICP. Hold.
- **39 Tier X** — excluded directory mis-tags. Never message.

---

## Running a wave (so the batch teaches you something)

1. **One opener per wave.** Don't mix openers inside a batch; log the exact `opener` value in
   `tracker.csv` (e.g. `1-Turnover`).
2. **10–15 new Day 0 messages per day, by hand.** 100 leads = 7–10 working days, and the Day 2 / 5 / 10
   follow-ups overlap with the next days' sends. Expect ~40–60 touches/day at full pace. If that's too
   much, run 50 per wave first — 4–5 days — and keep the other 50.
3. **Read the `fill_note` on the row before sending.** If the name is just "Airbnb" or "Airbnb Nyali",
   open `verified_url` and use the actual property/host name; if there isn't one, skip the row. Never
   send a generic opener to hit 100.
4. **Check at 30 sends.** If an opener is getting almost no replies after 30 sends, pause and look at
   the first line (specificity) before sending the rest. Change one thing at a time.
5. **After the wave, compare reply rate per opener** in `tracker.csv`. Different waves are different
   audiences (Tier A vs Tier B), so compare directionally, not as a lab test.
6. **Follow-ups are per opener** — `scripts.md` §3–§12. Stop the sequence the moment they reply.
