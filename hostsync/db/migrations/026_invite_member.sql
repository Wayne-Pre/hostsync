-- 026_invite_member.sql — an invitation binds the roster row it was sent for
--
-- A worker-link invite comes from a specific team_member row. When the cleaner
-- accepts, that exact row must get the login — otherwise a second row is
-- created and pausing the original leaves the job silently visible.

alter table cleaner_invite
  add column if not exists member_id uuid references team_member(id) on delete cascade;
