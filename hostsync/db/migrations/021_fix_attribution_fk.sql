-- 021_fix_attribution_fk.sql — correct 020 on databases where it already ran.
-- The append-only trigger forbids the UPDATE that ON DELETE SET NULL would do.
alter table transaction drop constraint if exists transaction_created_by_fkey;
