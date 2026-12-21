# Cold outreach for HostSync — the system

Your ICP does not scroll LinkedIn. They answer WhatsApp, they post on Instagram, and they are listed
on Airbnb and Google Maps. So this kit starts where they are, and it uses one format throughout:

> **Specific observation → cost of the problem → one small question.**
> No link. No price. No feature list. No "book a call" in message one.

The goal of message one is **not** a sale. It is a reply. Every script is written to earn one line
back, because a reply is the only thing that turns a cold number into a conversation.

The evidence behind the wording is in `research.md` — 25–50 word openers, one question, no links
(0 links 3.50% reply vs 2+ links 1.88%), tentative tone, and follow-ups that add something new
(58.6% of replies come from follow-ups, per Belkins' 7.5M-email analysis).

---

## The offer that does the converting

Not a demo. Not a trial login. **A free 15-minute setup on two of their own properties.**

Say it like this:

> "Give me 15 minutes and two of your units. I'll put the calendar, the cleaning jobs and the owner
> statement in for you, using your real bookings. You do no data entry. If it's not useful, you've
> lost 15 minutes."

Why this converts and "book a demo" does not: they are not being asked to evaluate software, they
are being offered relief from data entry. And the moment their own bookings are in it, the product
stops being abstract.

---

## The sequence (one person, four touches, ten days)

Each opener has its **own** follow-up sequence in `scripts.md` — voice note, checklist and close are
matched to the problem in the opener. Don't mix them.

| Day | Channel | What |
|---|---|---|
| 0 | WhatsApp text (or IG story reply / LinkedIn DM) | The opener matched to that lead. One question. Nothing else. |
| 2 | WhatsApp voice note (or short text) | 20–30 seconds, same person, adds one detail a text can't carry; asks what they use now. |
| 5 | WhatsApp + PDF | The matching one-page checklist. No ask. |
| 10 | WhatsApp | Close the loop: numbered reply options + "no hard feelings". |

Then stop. Four touches, one polite close. Anyone who says "later" goes into a list you re-open on
the date they gave you — not into a chase. Anyone who says stop is closed immediately.

**Volume:** 10–15 new conversations a day, written by hand. Not 200. In Kenya a WhatsApp number is a
personal number; the reception a mass message gets is the reception your brand gets.

---

## The 10 openers (in `scripts.md` §3–§12)

| # | Opener | Use for |
|---|---|---|
| 1 | **Turnover question** | Default: Tier A short-let / Airbnb / holiday-home operators |
| 2 | **Double booking** | Operators listing on 2+ channels |
| 3 | **Owner statement** | Property agencies / managers with owner-investors |
| 4 | **New listing** | A property or host that just launched |
| 5 | **Growing portfolio** | Agencies with 3+ units |
| 6 | **Referral / reception** | A business number or gatekeeper |
| 7 | **Channel partner** | Cleaners, linen suppliers, letting agents, furnishers |
| 8 | **Instagram story reply** | Reply to a story, not a cold DM |
| 9 | **LinkedIn DM** | After an accepted invite (warm-up first; cap at 3 messages) |
| 10 | **Founder Card** | Hard-to-reach owners, or when the normal angle stalls |

Each opener comes with: Day 0 text, Day 2 voice note (or text), Day 5 checklist, Day 10 close, and a
short note on why it works.

---

## Rules that decide whether this works

1. **Message one has no link, no price, no feature list, no "book a call".** Product name at most
   once, never the first words. Links trigger spam suspicion and get you ignored.
2. **Name the property, area or number of units.** "I saw your 3 listings in Nyali" is the whole game;
   "I hope this message finds you well" is the end of the conversation.
3. **One question per message, answerable in five words.** Not two questions.
4. **25–55 words on Day 0.** 2–4 short lines. If it scrolls, cut it.
5. **Write like you talk, and sound unsure rather than salesy.** "Quick question…", "I'm not sure…",
   "Would it be…", "Might". No "kindly", no "I am reaching out to inquire", no "I'd love to".
6. **No invented proof.** Never say "we work with 50 agencies" or quote results you don't have. Say
   "I'm building HostSync" or "I build". Demo data is always labelled demo data.
7. **Send between 08:30–10:00 or 17:00–19:00 EAT, Mon–Sat.** Not before 8am, not after 7pm, not
   Sunday. Property ops people are on their phones before the first check-out and after the last
   check-in.
8. **Voice notes beat text in Kenya — but only after a text opener.** A cold voice note from an
   unknown number is deleted; a second voice note from someone who already texted is played.
9. **Never send the same message twice in a row to the same person.** Each follow-up adds one new
   thing; never "just checking in".
10. **Stop on reply, stop on "stop".** A reply means you're in a conversation, not a sequence.
11. **Log everything, including which opener you used.** `tracker.csv`. If you cannot say what your
    reply rate is, you are guessing. After ~30 sends of an opener, compare replies and change one
    thing at a time.

---

## Files

| File | Use |
|---|---|
| `scripts.md` | All 10 openers with their own follow-up sequences, reply handling, email, cold call, voice note rules |
| `research.md` | The evidence behind the scripts: sources, numbers, structure, wording, what was deliberately left out |
| `batches/` | The opener batch plan: 5 waves with lead files ready to work, plus a leftover Tier A file. Start with `batches/README.md` and `batch-01-opener-1-turnover.csv` |
| `targeting.md` | Where to find them: Maps/Airbnb/Instagram/LinkedIn search strings, and the daily list routine |
| `objections.md` | The six things they will say, and the honest answer to each; the 15-minute setup runbook |
| `tracker.csv` | One row per person, from first message to booked setup (includes `opener` column) |
| `assets/*.pdf` | The one-page checklists and one-pager the follow-ups attach (`assets/src/` has editable HTML) |
| `leads/MASTER-leads.xlsx` | The live lead list — every real business found on Google Maps, Google Places and BusinessList.co.ke, tiered A/B/C, with a `wa_chat_link` per mobile number |
| `batches/README.md` | Which leads go to which opener: 5 waves (100 + 78 + 100 + 65 + 100) with ready-to-work CSVs and `batches.xlsx` |
| `leads/README.md` | Columns, tiers, sources and the daily routine for working the list |

---

## Where the numbers come from

- **Google Maps** — "short term rental management Nairobi", "Airbnb management Diani", "property
  management Mombasa". Multi-unit operators have a listing; single-unit owners usually do not.
- **Airbnb / Booking.com** — search the area, open a listing, check the host profile: "X listings" is
  your qualification filter. 3+ listings = feels the turnover pain. 1 listing = be polite, move on.
- **Instagram** — the handle is usually in the listing photos or the agency's Google profile. Reply to
  a story about a check-in, not to a cold DM.
- **LinkedIn People search** — `property manager` + Nairobi / Mombasa / Kisumu, then **cross to
  WhatsApp via their agency website**. LinkedIn is the directory, not the channel.
- **Channel partners** — commercial cleaners, linen suppliers, furnishers, letting agents. They
  already sit inside 10–30 of your ICP's operations.
