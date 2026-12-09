-- 027_admin_gate.sql — superadmin, signup approval and invitation gate
--
-- The owner needs one account that can see who signed up and decide who may
-- use the system. Default state stays 'open' / 'approved' so every existing
-- flow and test behaves exactly as before until the owner changes the policy.

alter table app_user
  add column if not exists is_superadmin boolean not null default false,
  add column if not exists signup_status text not null default 'approved'
    check (signup_status in ('pending', 'approved', 'rejected')),
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references app_user(id) on delete set null;

create table if not exists signup_policy (
  singleton  boolean primary key default true check (singleton),
  mode       text not null default 'open' check (mode in ('open', 'approval', 'invite')),
  updated_at timestamptz not null default now(),
  updated_by uuid references app_user(id) on delete set null
);

insert into signup_policy (singleton, mode) values (true, 'open')
  on conflict (singleton) do nothing;

create table if not exists signup_allowlist (
  email      text primary key,
  note       text,
  created_at timestamptz not null default now(),
  created_by uuid references app_user(id) on delete set null
);
