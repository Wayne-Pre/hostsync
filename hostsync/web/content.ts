/**
 * Landing-page content (F-01 / F-02).
 *
 * It lives in one module so the test can assert *this* text renders — the copy
 * is a product decision, not something to be re-typed inside a component.
 */

export interface FeatureCopy {
  id: string;
  title: string;
  body: string;
}

/** The eight explainer cards of F-02, in the order the original shows them. */
export const FEATURES: readonly FeatureCopy[] = [
  {
    id: 'property-hub',
    title: 'Property hub',
    body: 'Rate, layout, channel mix, settling account and next arrival for every property on one card that never disagrees with the ledger.',
  },
  {
    id: 'calendar',
    title: 'One calendar',
    body: 'Twenty-one days across the whole portfolio. A confirmed stay physically cannot share a night with another one.',
  },
  {
    id: 'turnovers',
    title: 'Turnovers',
    body: 'Every confirmed arrival schedules its cleaning window with a checklist, an assignee and a due time — not a note in someone’s phone.',
  },
  {
    id: 'inbox',
    title: 'Guest inbox',
    body: 'Every channel’s messages in one thread per stay, with replies recorded against the booking they belong to.',
  },
  {
    id: 'reviews',
    title: 'Reviews',
    body: 'Ratings, response rate and review requests, so a good stay turns into the next booking instead of a missed follow-up.',
  },
  {
    id: 'financials',
    title: 'Financials',
    body: 'Credits, expenses and net income per property, with posted money separated from what is only expected.',
  },
  {
    id: 'statements',
    title: 'Owner statements',
    body: 'Gross, expenses and management fee reconciled to the shilling, snapshotted at the rate that applied when the stay happened.',
  },
  {
    id: 'sync-health',
    title: 'Sync health',
    body: 'Which calendars are live, which are stale and which failed — with the last successful check, never a silent stale feed.',
  },
];

export const STEPS: readonly { title: string; body: string }[] = [
  {
    title: 'Add the property',
    body: 'Rate, cleaning fee, owner and the accounts that settle it. Two minutes, no spreadsheet.',
  },
  {
    title: 'Point it at your channels',
    body: 'Paste each iCal link once. HostSync holds the nights and refuses a double booking at the database.',
  },
  {
    title: 'Work the week',
    body: 'Turndays, guests, reviews and money are already attached to the stays on the grid.',
  },
];

export const STATS: readonly { value: string; label: string }[] = [
  { value: '1 grid', label: 'every property' },
  { value: '0 double bookings', label: 'enforced by the database' },
  { value: '3 ways in', label: 'import, manual, direct' },
];

/** Short, verifiable promises — each one is true in the shipped product. */
export const SIGNALS: readonly string[] = [
  'Append-only ledger',
  'Integer-cent accounting',
  'Database-enforced no overlaps',
  'Frozen owner statements',
  'Named audit trail',
  '404 on foreign IDs',
  'Argon2id passwords',
  'Nightly SQL backups',
];

/** Measured facts from the load check and the deployed stack. */
export const PROOF: readonly { value: string; label: string }[] = [
  { value: '171 ms', label: 'dashboard p95 with 200 properties' },
  { value: '16', label: 'Postgres major version' },
  { value: '30 min', label: 'calendar sync interval' },
  { value: '100 %', label: 'your data, exportable as SQL' },
];

export interface Pillar {
  id: string;
  label: string;
  title: string;
  body: string;
}

/** The four things a careful operator checks before trusting a system. */
export const PILLARS: readonly Pillar[] = [
  {
    id: 'ledger',
    label: 'MONEY',
    title: 'The ledger never forgets',
    body: 'Every posted entry is append-only. A correction is a reversing entry pointing at the row it cancels — never a silent edit to money already reported.',
  },
  {
    id: 'statements',
    label: 'OWNERS',
    title: 'Frozen, then sealed',
    body: 'An owner statement is built from the current ledger as a draft. Approval snapshots every line; payment seals it. A later expense cannot rewrite a settled number.',
  },
  {
    id: 'isolation',
    label: 'ACCESS',
    title: 'Isolation you can verify',
    body: 'One account, one portfolio. A guessed property id returns 404, not someone else’s data. Guests, money and cleaners never cross workspaces by accident.',
  },
  {
    id: 'proof',
    label: 'FIELD WORK',
    title: 'Proof with a name on it',
    body: 'A cleaner starts the job, ticks the room checklist, adds the required photos and submits a review. Every step carries the worker’s name and a timestamp.',
  },
];
