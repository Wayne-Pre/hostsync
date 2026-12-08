/**
 * Part 3 — the cleaner directory. An agent can see the cleaners already in
 * their roster plus the shared pool inside their agency, filtered by area and
 * trust. Adding somebody from the pool is an invitation the cleaner accepts;
 * nobody is silently bound into another workspace.
 */
import { query, queryOne, withTransaction } from './db.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors.ts';

export interface DirectoryEntry {
  userId: string;
  name: string;
  email: string | null;
  homeArea: string | null;
  serviceAreas: string[];
  trusted: boolean;
  available: boolean;
  reliabilityPct: number;
  inMyRoster: boolean;
  openJobs: number;
  workspace: string | null;
}

export interface Invite {
  id: string;
  portfolioId: string;
  workspace: string;
  agency: string | null;
  invitedBy: string | null;
  status: string;
  createdAt: string;
}

interface UserRow {
  id: string;
  agency_id: string | null;
  account_role: string;
  display_name: string | null;
}

async function loadUser(userId: string): Promise<UserRow> {
  const row = await queryOne<UserRow>(
    'select id, agency_id, account_role, display_name from app_user where id = $1',
    [userId]
  );
  if (!row) throw new NotFoundError('user');
  return row;
}

/** Cleaners this workspace may work with: its own roster + the agency pool. */
export async function listDirectory(portfolioId: string, userId: string): Promise<DirectoryEntry[]> {
  const me = await loadUser(userId);
  const rows = await query<{
    user_id: string;
    name: string;
    email: string | null;
    home_area: string | null;
    service_areas: string[] | null;
    trusted: boolean;
    available: boolean;
    reliability_pct: number;
    portfolio_id: string;
    workspace: string;
    in_my_roster: boolean;
  }>(
    `select u.id as user_id,
            coalesce(nullif(btrim(u.display_name), ''), split_part(u.email, '@', 1)) as name,
            u.email,
            cp.home_area, cp.service_areas,
            coalesce(cp.available, true) as available,
            coalesce(m.trusted, false) as trusted,
            coalesce(m.reliability_pct, 0) as reliability_pct,
            pf.id as portfolio_id, pf.name as workspace,
            (m.portfolio_id = $1) as in_my_roster
       from team_member m
       join app_user u on u.id = m.user_id and u.account_role = 'cleaner'
       join portfolio pf on pf.id = m.portfolio_id
       left join cleaner_profile cp on cp.user_id = u.id
      where m.active and m.user_id is not null
        and (m.portfolio_id = $1 or ($2::uuid is not null and u.agency_id = $2))
      order by trusted desc, m.reliability_pct desc, name`,
    [portfolioId, me.agency_id]
  );

  const byUser = new Map<string, DirectoryEntry>();
  for (const row of rows) {
    const existing = byUser.get(row.user_id);
    if (existing) {
      existing.inMyRoster = existing.inMyRoster || row.in_my_roster;
      existing.trusted = existing.trusted || row.trusted;
      existing.reliabilityPct = Math.max(existing.reliabilityPct, row.reliability_pct);
      continue;
    }
    byUser.set(row.user_id, {
      userId: row.user_id,
      name: row.name,
      email: row.email,
      homeArea: row.home_area,
      serviceAreas: row.service_areas ?? [],
      trusted: row.trusted,
      available: row.available,
      reliabilityPct: row.reliability_pct,
      inMyRoster: row.in_my_roster,
      openJobs: 0,
      workspace: row.in_my_roster ? null : row.workspace,
    });
  }
  if (byUser.size === 0) return [];

  const ids = [...byUser.keys()];
  const loads = await query<{ user_id: string; count: number }>(
    `select tm.user_id, count(t.id)::int as count
       from team_member tm
       join task t on t.assignee = tm.name and t.status not in ('done', 'cancelled')
      where tm.user_id = any($1::uuid[])
      group by tm.user_id`,
    [ids]
  );
  for (const entry of loads) {
    const target = byUser.get(entry.user_id);
    if (target) target.openJobs = entry.count;
  }
  return [...byUser.values()];
}

/** Rank by area match first, then trust, reliability and current load. */
export function rankDirectory(entries: DirectoryEntry[], area?: string | null): DirectoryEntry[] {
  const wanted = area?.trim().toLowerCase() ?? '';
  return [...entries].sort((a, b) => {
    const aMatch = wanted && (a.homeArea ?? '').toLowerCase().includes(wanted) ? 1 : 0;
    const bMatch = wanted && (b.homeArea ?? '').toLowerCase().includes(wanted) ? 1 : 0;
    return bMatch - aMatch ||
      Number(b.trusted) - Number(a.trusted) ||
      b.reliabilityPct - a.reliabilityPct ||
      a.openJobs - b.openJobs;
  });
}

export async function setProfile(input: {
  userId: string;
  homeArea: string | null;
  serviceAreas: string[];
  available: boolean;
}): Promise<void> {
  const me = await loadUser(input.userId);
  if (me.account_role !== 'cleaner') throw new ForbiddenError('only field workers have a cleaner profile');
  const homeArea = input.homeArea?.trim().slice(0, 80) || null;
  const areas = input.serviceAreas
    .map((entry) => entry.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 20);
  await query(
    `insert into cleaner_profile (user_id, home_area, service_areas, available, updated_at)
     values ($1, $2, $3::jsonb, $4, now())
     on conflict (user_id) do update
       set home_area = excluded.home_area, service_areas = excluded.service_areas,
           available = excluded.available, updated_at = now()`,
    [input.userId, homeArea, JSON.stringify(areas), input.available]
  );
}

export async function getProfile(userId: string) {
  return queryOne<{
    home_area: string | null;
    service_areas: string[];
    available: boolean;
  }>('select home_area, service_areas, available from cleaner_profile where user_id = $1', [userId]);
}

/** Invite a cleaner from the pool into this workspace. Never auto-adds. */
export async function inviteCleaner(input: {
  portfolioId: string;
  userId: string;
  invitedBy: string;
  /** Agency pool invites are scoped; a direct roster invite may cross agencies
   *  because the cleaner, not the agent, decides whether to accept. */
  requireSameAgency?: boolean;
  /** The exact roster row a worker-link invitation belongs to. */
  memberId?: string;
}): Promise<Invite> {
  const me = await loadUser(input.invitedBy);
  const candidate = await loadUser(input.userId);
  if (candidate.account_role !== 'cleaner') throw new ValidationError('only a cleaner login can be invited', 'userId');
  if (input.requireSameAgency !== false && (me.agency_id === null || candidate.agency_id !== me.agency_id)) {
    throw new ForbiddenError('that cleaner is not in your agency');
  }
  const duplicate = await queryOne<{ id: string }>(
    `select id from team_member where portfolio_id = $1 and user_id = $2`,
    [input.portfolioId, input.userId]
  );
  if (duplicate) throw new ConflictError('that cleaner is already on your roster');
  const pending = await queryOne<{ id: string }>(
    `select id from cleaner_invite
      where portfolio_id = $1 and user_id = $2 and status = 'pending' and expires_at > now()`,
    [input.portfolioId, input.userId]
  );
  if (pending) throw new ConflictError('an invitation is already waiting for that cleaner');

  const row = await queryOne<{
    id: string;
    created_at: Date;
    workspace: string;
    agency: string | null;
  }>(
    `insert into cleaner_invite (portfolio_id, user_id, invited_by, member_id)
     values ($1, $2, $3, $4)
     returning id, created_at,
       (select name from portfolio where id = $1) as workspace,
       (select name from agency where id = $5) as agency`,
    [input.portfolioId, input.userId, input.invitedBy, input.memberId ?? null, me.agency_id]
  );
  if (!row) throw new Error('invite insert returned no row');
  return {
    id: row.id,
    portfolioId: input.portfolioId,
    workspace: row.workspace,
    agency: row.agency,
    invitedBy: me.display_name ?? 'An agent',
    status: 'pending',
    createdAt: row.created_at.toISOString(),
  };
}

/** The agency admin can list the pool and invite a cleaner into an agent's team. */
export async function agencyPool(agencyId: string): Promise<DirectoryEntry[]> {
  const rows = await query<{
    user_id: string;
    name: string;
    email: string | null;
    home_area: string | null;
    service_areas: string[] | null;
    available: boolean;
    trusted: boolean;
    reliability_pct: number;
    workspace: string;
  }>(
    `select u.id as user_id,
            coalesce(nullif(btrim(u.display_name), ''), split_part(u.email, '@', 1)) as name,
            u.email, cp.home_area, cp.service_areas,
            coalesce(cp.available, true) as available,
            coalesce(m.trusted, false) as trusted,
            coalesce(m.reliability_pct, 0) as reliability_pct,
            pf.name as workspace
       from team_member m
       join app_user u on u.id = m.user_id and u.account_role = 'cleaner'
       join portfolio pf on pf.id = m.portfolio_id
       left join cleaner_profile cp on cp.user_id = u.id
      where m.active and u.agency_id = $1
      order by m.trusted desc, m.reliability_pct desc, name`,
    [agencyId]
  );
  const byUser = new Map<string, DirectoryEntry>();
  for (const row of rows) {
    const existing = byUser.get(row.user_id);
    if (existing) {
      existing.trusted = existing.trusted || row.trusted;
      existing.reliabilityPct = Math.max(existing.reliabilityPct, row.reliability_pct);
      continue;
    }
    byUser.set(row.user_id, {
      userId: row.user_id,
      name: row.name,
      email: row.email,
      homeArea: row.home_area,
      serviceAreas: row.service_areas ?? [],
      trusted: row.trusted,
      available: row.available,
      reliabilityPct: row.reliability_pct,
      inMyRoster: false,
      openJobs: 0,
      workspace: row.workspace,
    });
  }
  return [...byUser.values()];
}

/** An agent or the agency admin can mark a cleaner trusted in a workspace. */
export async function setTrusted(portfolioId: string, memberId: string, trusted: boolean): Promise<void> {
  const updated = await queryOne<{ id: string }>(
    'update team_member set trusted = $3 where id = $1 and portfolio_id = $2 returning id',
    [memberId, portfolioId, trusted]
  );
  if (!updated) throw new NotFoundError('team member');
}

export async function invitesForCleaner(userId: string): Promise<Invite[]> {
  const rows = await query<{
    id: string;
    portfolio_id: string;
    workspace: string;
    agency: string | null;
    invited_by: string | null;
    status: string;
    created_at: Date;
  }>(
    `select i.id, i.portfolio_id, pf.name as workspace, a.name as agency,
            u.display_name as invited_by, i.status, i.created_at
       from cleaner_invite i
       join portfolio pf on pf.id = i.portfolio_id
       left join app_user u on u.id = i.invited_by
       left join app_user owner on owner.id = pf.owner_id
       left join agency a on a.id = owner.agency_id
      where i.user_id = $1 and i.status = 'pending' and i.expires_at > now()
      order by i.created_at desc`,
    [userId]
  );
  return rows.map((row) => ({
    id: row.id,
    portfolioId: row.portfolio_id,
    workspace: row.workspace,
    agency: row.agency,
    invitedBy: row.invited_by,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  }));
}

/** Accepting is the only way a new roster row becomes active for a cleaner. */
export async function respondToInvite(
  inviteId: string,
  userId: string,
  accept: boolean
): Promise<void> {
  await withTransaction(async (client) => {
    const result = await client.query<{
      id: string;
      portfolio_id: string;
      user_id: string;
      member_id: string | null;
      status: string;
      expires_at: Date;
    }>(
      `select id, portfolio_id, user_id, member_id, status, expires_at from cleaner_invite
        where id = $1 and user_id = $2 for update`,
      [inviteId, userId]
    );
    const invite = result.rows[0];
    if (!invite) throw new NotFoundError('invitation');
    if (invite.status !== 'pending' || invite.expires_at < new Date()) {
      throw new ConflictError('that invitation is no longer available');
    }
    if (!accept) {
      await client.query('update cleaner_invite set status = $2 where id = $1', [inviteId, 'declined']);
      return;
    }

    const cleaner = await client.query<{ display_name: string | null; email: string }>(
      'select display_name, email from app_user where id = $1',
      [userId]
    );
    const person = cleaner.rows[0];
    if (!person) throw new NotFoundError('user');
    const name = person.display_name?.trim() || person.email.split('@')[0]!;
    const profile = await client.query<{ home_area: string | null }>(
      'select home_area from cleaner_profile where user_id = $1',
      [userId]
    );
    const invitedRow = invite.member_id
      ? await client.query<{ id: string }>(
          'select id from team_member where id = $1 and portfolio_id = $2',
          [invite.member_id, invite.portfolio_id]
        )
      : { rows: [] as Array<{ id: string }> };
    const existing = invitedRow.rows[0]
      ? invitedRow
      : await client.query<{ id: string }>(
          'select id from team_member where portfolio_id = $1 and user_id = $2',
          [invite.portfolio_id, userId]
        );
    if (existing.rows[0]) {
      await client.query(
        'update team_member set active = true, user_id = $3, name = $2 where id = $1',
        [existing.rows[0].id, name, userId]
      );
    } else {
      await client.query(
        `insert into team_member (portfolio_id, name, role, user_id, active, area)
         values ($1, $2, 'cleaner', $3, true, $4)`,
        [invite.portfolio_id, name, userId, profile.rows[0]?.home_area ?? null]
      );
    }
    await client.query('update app_user set disabled = false where id = $1', [userId]);
    await client.query('update cleaner_invite set status = $2 where id = $1', [inviteId, 'accepted']);
  });
}
