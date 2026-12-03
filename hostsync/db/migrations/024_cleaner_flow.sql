-- 024_cleaner_flow.sql — proof slots and issues for the cleaner guided flow
--
-- A turnover has a standard set of photographic proof slots, so "done" means
-- more than a ticked checklist. Issues raised on site are attributed to the
-- worker and stay with the job for the dispatcher to read.

alter table task
  add column if not exists required_photo_categories jsonb not null default '[]'::jsonb;

alter table task_photo
  add column if not exists category text;

create table if not exists task_issue (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references task(id) on delete cascade,
  portfolio_id uuid not null references portfolio(id) on delete cascade,
  actor_id     uuid references app_user(id) on delete set null,
  body         text not null,
  created_at   timestamptz not null default now()
);

create index if not exists task_issue_task_idx on task_issue (task_id, created_at);

-- Every existing turnover gets the same six slots that new ones get. Other
-- task kinds keep an empty list: they need no standard photographic proof.
update task
   set required_photo_categories =
         '["Kitchen","Bathroom","Bedroom","Living Room","Entrance","Final Overview"]'::jsonb
 where kind = 'turnover'
   and jsonb_array_length(required_photo_categories) = 0;
