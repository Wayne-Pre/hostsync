-- 028_demo_separation.sql — demo data must never be counted with real data.
--
-- The seeded showcase (demo@hostsync.app, its agency and agents, the field
-- worker login) is marked explicitly, so every owner-console number can be
-- computed over real accounts only. The flag is additive and defaults to
-- false: nothing that exists today becomes demo by accident.

alter table app_user  add column if not exists is_demo boolean not null default false;
alter table portfolio add column if not exists is_demo boolean not null default false;
alter table agency    add column if not exists is_demo boolean not null default false;

-- Backfill the identities the demo seed creates. Matching on the exact
-- addresses keeps a real signup with a similar name untouched.
update app_user set is_demo = true
 where lower(email) in (
   'demo@hostsync.app',
   'agency@hostsync.app',
   'brian@hostsync.app',
   'grace@hostsync.app',
   'cleaner@hostsync.app'
 );

update portfolio p set is_demo = true
  from app_user u
 where u.id = p.owner_id and u.is_demo;

update agency a set is_demo = true
 where a.admin_user_id in (select id from app_user where is_demo);

create index if not exists app_user_demo_idx on app_user (is_demo);
create index if not exists portfolio_demo_idx on portfolio (is_demo);
