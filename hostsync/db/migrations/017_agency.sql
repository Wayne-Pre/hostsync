-- 017_agency.sql — an agency above its agents' workspaces
--
-- The product is one account = one portfolio. An agency does not share a
-- portfolio: each agent keeps their own workspace and the agency sits above
-- them. The admin is named here; agents point at the agency through
-- app_user.agency_id. No new account_role is introduced, so every existing
-- requirePortfolio() path keeps working exactly as it did.

create table if not exists agency (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) > 0),
  currency      char(3) not null default 'KES',
  admin_user_id uuid not null unique references app_user(id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

drop trigger if exists agency_set_updated_at on agency;
create trigger agency_set_updated_at before update on agency
  for each row execute function set_updated_at();

alter table app_user add column if not exists agency_id uuid
  references agency(id) on delete set null;

create index if not exists app_user_agency_idx on app_user (agency_id)
  where agency_id is not null;

-- Every transfer and agent-level change is recorded: an agency needs to be
-- able to say who moved a property and when.
create table if not exists agency_event (
  id         uuid primary key default gen_random_uuid(),
  agency_id  uuid not null references agency(id) on delete cascade,
  actor_id   uuid references app_user(id) on delete set null,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists agency_event_agency_idx
  on agency_event (agency_id, created_at desc);
