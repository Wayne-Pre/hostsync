# HostSync lead list — how it was built and how to use it

**Files**

| File | What it is |
|---|---|
| `MASTER-leads.xlsx` | The spreadsheet. 1,124 rows, one per business, sorted by tier, filter on row 1. |
| `MASTER-leads.csv` | Same data, plain UTF-8 (import into Google Sheets / any CRM). |
| `google-maps.csv` | Raw Google Maps pass (800+ listings: name, category, area, phone where published). |
| `google-maps-uncontacted.csv` | Maps listings where no phone was published — check the website/Instagram manually before spending a message |
| `google-places.csv` | Raw Google local-listings pass (56). |
| `businesslist-full.csv` | Raw BusinessList.co.ke profiles (765: name, category, city, phone, address, tagline). |

**Rebuild with** `node marketing/outreach/merge-leads.mjs` (dedupes by phone, re-tiers, rewrites both master files).

**Batches:** `node marketing/outreach/make-batches.mjs` splits the master into opener batches in `../batches/` — see `../batches/README.md` for the wave plan (which opener on which leads).

---

## Columns

| Column | Meaning |
|---|---|
| `tier` | **A** core ICP (short-let / Airbnb operator or manager) · **B** property manager / agency / channel partner (cleaner, linen, furnishing, letting) · **C** adjacent, verify before contacting · **X** excluded as a directory mis-tag (not a property business) |
| `name` | Business name as listed |
| `category` | The category Google or the directory assigned |
| `city` | City / area |
| `phone` | Normalised to `+254…`. Primary contact. |
| `wa_chat_link` | `https://wa.me/…` — opens WhatsApp on that number. Only filled for mobile numbers (+2547 / +2541), which is almost every Tier A/B lead. |
| `phone_alt` | Second number found on the same profile, when there was one |
| `whatsapp_verified` | Only filled when the source actually contained a `wa.me` link — otherwise blank |
| `email` | Blank unless the source published one (few do) |
| `website` | Only when the source published a real external site |
| `address` | Street / building line from the listing |
| `units_hint` | Anything the source said about portfolio size ("12 apartments") |
| `why_it_fits` | One-line reason for the tier — use it to pick the opener |
| `tagline` | The business's own description, straight from the source |
| `source` | `Google Maps` / `Google Places` / `BusinessList.co.ke` |
| `verified_url` | The exact page the row was read from. Every row has one. |

## What is a real lead here

- Every row is a **real business** that **published a phone number** on Google Maps, Google local listings, or BusinessList.co.ke.
- Nothing is guessed: no invented emails, no scraped-number spray. If a column is blank, the source did not publish it.
- `+2547…` / `+2541…` are mobile numbers — in Kenya those are WhatsApp-reachable and are the channel in `scripts.md` §3–§9 (the WhatsApp openers). Landlines (`+25420…`, `+25441…`, `+25442…`) are not WhatsApp; use the call script or look for a mobile on their site.
- Duplicate phones are merged; the first-seen name wins.

## Tier counts (after merge)

| Tier | Count | What it is |
|---|---|---|
| A | 247 | Short-let / Airbnb / holiday-home / serviced-apartment operators and hosts |
| B | 450 | Property managers, estate & letting agents, cleaners, linen suppliers, furnishers, valuers |
| C | 388 | Adjacent (hotels, hostels, tour operators) — verify before contacting |
| X | 39 | Excluded — directory mis-tags (logistics, pest control, software, financial firms) |
| **Total** | **1,124** | Every row has a real, normalised phone number |

Source split: BusinessList.co.ke 765 · Google Maps 303 (with phone) · Google Places 56.

ALL 247 Tier A and 450 Tier B rows are on mobile numbers (+2547 / +2541) — WhatsApp-reachable, which is the channel in `scripts.md` §3–§9 (the WhatsApp openers). Re-run `node marketing/outreach/merge-leads.mjs` any time a raw file changes; it dedupes by phone, re-tiers and rewrites both master files.

## How to work the list (daily, 10–15 messages)

1. Filter `tier = A` first. Those are operators in the exact business.
2. Open `wa_chat_link`, pick the opener that matches the lead (`marketing/outreach/scripts.md` §3–§9) and fill in the area/property/units.
3. Log the row in `marketing/outreach/tracker.csv` (including the `opener` you used).
4. When Tier A is exhausted, move to Tier B and use the partner script (`scripts.md` §9 — Opener 7).
5. Tier C is a reserve list; verify it's a property business before spending a message.

## Sources & limits

- **Google Maps** (`maps.google.com`) — richest, because Google's own category ("Short term apartment rental agency", "Vacation home rental agency") is the qualification signal. Phones appear on roughly 40% of result cards; the rest were read from each place page in a second pass.
- **Google Places** (`udm=local`) — the first pass; gave category + phone directly.
- **BusinessList.co.ke** — a Kenyan B2B directory. Its "property management" category is loose (had logistics, pest control, financial firms), so every row is checked by name + tagline and bad ones are demoted to Tier X.
- **Google web search / DuckDuckGo / Bing** — rate-limited or bot-blocked from this network; not used for the final list.
- **Airbnb / Booking.com host listings** — not scraped (login walls); the Maps category is the proxy for "runs multiple units".

Exact-browser reproduction: `node marketing/outreach/harvest-maps.mjs`, `harvest-maps2.mjs`, `harvest-places.mjs`, `harvest-directory-full.mjs`, then `merge-leads.mjs`.
