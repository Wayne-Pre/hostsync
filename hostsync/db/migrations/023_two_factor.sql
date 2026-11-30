-- 023_two_factor.sql — office accounts can require a second factor
--
-- Field-worker logins stay password-only: a cleaner should not need an
-- authenticator app. Owners, agency admins and agents can opt in.

alter table app_user
  add column if not exists totp_secret text,
  add column if not exists totp_enabled boolean not null default false,
  add column if not exists recovery_hashes jsonb not null default '[]'::jsonb;

create table if not exists two_factor_challenge (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references app_user(id) on delete cascade,
  token_hash bytea not null unique,
  attempts   int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '5 minutes'
);

create index if not exists two_factor_challenge_user_idx on two_factor_challenge (user_id);
