-- 025_cleaner_directory.sql — cleaners an agent can find, trust and invite
--
-- A cleaner keeps one login. Each workspace holds a roster row with the local
-- rate and the area/trust facts an agent needs to choose them. An invitation
-- is explicit: a cleaner accepts before a new roster row becomes active.

alter table team_member
  add column if not exists area text,
  add column if not exists trusted boolean not null default false;

create table if not exists cleaner_profile (
  user_id      uuid primary key references app_user(id) on delete cascade,
  home_area    text,
  service_areas jsonb not null default '[]'::jsonb,
  available    boolean not null default true,
  updated_at   timestamptz not null default now()
);

create table if not exists cleaner_invite (
  id           uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references portfolio(id) on delete cascade,
  user_id      uuid not null references app_user(id) on delete cascade,
  invited_by   uuid references app_user(id) on delete set null,
  status       text not null default 'pending'
                 check (status in ('pending', 'accepted', 'declined')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days'
);

create unique index if not exists cleaner_invite_pending_idx
  on cleaner_invite (portfolio_id, user_id) where status = 'pending';

create index if not exists cleaner_invite_user_idx on cleaner_invite (user_id, status);
