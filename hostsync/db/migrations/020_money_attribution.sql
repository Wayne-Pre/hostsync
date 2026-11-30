-- 020_money_attribution.sql — every money-changing action knows who did it
--
-- Statements already carry approved_by / paid_by (migration 013). Bookings and
-- ledger rows now carry the actor too, so an agency can answer "who marked
-- this stay paid?" and "who entered this expense?" without guessing.

alter table booking
  add column if not exists confirmed_by uuid references app_user(id) on delete set null,
  add column if not exists cancelled_by uuid references app_user(id) on delete set null;

-- No FK here: the ledger is append-only, so ON DELETE SET NULL would issue an
-- UPDATE that the append-only trigger correctly refuses during account erasure.
alter table transaction add column if not exists created_by uuid;

create index if not exists transaction_created_by_idx on transaction (created_by)
  where created_by is not null;
