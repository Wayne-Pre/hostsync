-- 018_shared_cleaners.sql — one cleaner may work for several agents
--
-- An agency's cleaners are shared. The old unique user_id made a login belong
-- to exactly one roster, which forced three logins for one person. A worker
-- now belongs to several rosters, one membership per portfolio.

alter table team_member drop constraint if exists team_member_user_id_key;

create unique index if not exists team_member_user_portfolio_key
  on team_member (user_id, portfolio_id)
  where user_id is not null;
