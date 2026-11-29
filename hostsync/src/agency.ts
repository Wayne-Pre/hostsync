/**
 * Agency — the layer above agent workspaces.
 *
 * The product's isolation is one account = one portfolio. An agency does not
 * break that: each agent is an ordinary owner with their own portfolio, and the
 * agency admin is the only account that may create them and read the roll-up.
 * Nothing here changes requirePortfolio(), so every existing screen keeps
 * working and Agent A still cannot see Agent B.
 */
import { query, queryOne, withTransaction } from './db.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from './errors.ts';
import { assertPasswordAcceptable, hashPassword } from './auth/passwords.ts';
import { revokeAllSessions } from './auth/sessions.ts';
import { normalizeEmail } from './auth/tokens.ts';

export interface Agency {
  id: string;
  name: string;
  currency: string;
  adminUserId: string;
}

export interface AgencyAgent {
  id: string;
  name: string;
  email: string;
  portfolioId: string;
  portfolioName: string;
  properties: number;
  openTasks: number;
  disabled: boolean;
  createdAt: string;
}

export interface AgencyTotals {
  agents: number;
  properties: number;
  staysToday: number;
  openTasks: number;
  draftStatements: number;
  monthRevenueCents: number;
}

export interface AgencyOverview {
  agency: Agency;
  totals: AgencyTotals;
  agents: AgencyAgent[];
}

interface AgencyRow {
  id: string;
  name: string;
  currency: string;
  admin_user_id: string;
}

function mapAgency(row: AgencyRow): Agency {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency,
    adminUserId: row.admin_user_id,
  };
}

/** The agency this account administers, or null. Never inferred from input. */
export async function agencyForAdmin(userId: string): Promise<Agency | null> {
  const row = await queryOne<AgencyRow>(
    'select id, name, currency, admin_user_id from agency where admin_user_id = $1',
    [userId]
  );
  return row ? mapAgency(row) : null;
}

export async function requireAgencyAdmin(userId: string): Promise<Agency> {
  const agency = await agencyForAdmin(userId);
  if (!agency) {
    throw new ForbiddenError('this screen is for an agency admin');
  }
  return agency;
}

/** Promote an existing owner account into an agency admin. Idempotence is a 409. */
export async function createAgency(userId: string, nameInput: unknown): Promise<Agency> {
  const name = typeof nameInput === 'string' ? nameInput.trim() : '';
  if (name.length === 0) throw new ValidationError('agency name is required', 'name');
  if (name.length > 120) throw new ValidationError('agency name is too long', 'name');

  const user = await queryOne<{ account_role: string; agency_id: string | null }>(
    'select account_role, agency_id from app_user where id = $1',
    [userId]
  );
  if (!user) throw new NotFoundError('user');
  if (user.account_role !== 'owner') {
    throw new ForbiddenError('only a workspace owner can run an agency');
  }
  if (user.agency_id) {
    throw new ConflictError('this account already belongs to an agency');
  }

  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string }>(
      'select id from agency where admin_user_id = $1',
      [userId]
    );
    if (existing.rows[0]) {
      throw new ConflictError('this account already runs an agency');
    }

    const inserted = await client.query<AgencyRow>(
      `insert into agency (name, admin_user_id) values ($1, $2)
       returning id, name, currency, admin_user_id`,
      [name, userId]
    );
    const row = inserted.rows[0];
    if (!row) throw new Error('agency insert returned no row');

    // The admin belongs to the agency too, so listing and auditing stay simple.
    await client.query('update app_user set agency_id = $2 where id = $1', [userId, row.id]);
    await client.query(
      `insert into agency_event (agency_id, actor_id, action, detail)
       values ($1, $2, 'agency_created', $3::jsonb)`,
      [row.id, userId, JSON.stringify({ name })]
    );

    return mapAgency(row);
  });
}

interface AgentRow {
  id: string;
  name: string;
  email: string;
  disabled: boolean;
  created_at: Date;
  portfolio_id: string;
  portfolio_name: string;
  properties: number;
  open_tasks: number;
}

function mapAgent(row: AgentRow): AgencyAgent {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    portfolioId: row.portfolio_id,
    portfolioName: row.portfolio_name,
    properties: Number(row.properties),
    openTasks: Number(row.open_tasks),
    disabled: row.disabled,
    createdAt: row.created_at.toISOString(),
  };
}

const AGENT_QUERY = `
  select u.id,
         coalesce(nullif(btrim(u.display_name), ''), split_part(u.email, '@', 1)) as name,
         u.email,
         u.disabled,
         u.created_at,
         p.id as portfolio_id,
         p.name as portfolio_name,
         coalesce(pc.properties, 0) as properties,
         coalesce(tc.open_tasks, 0) as open_tasks
    from app_user u
    join lateral (
      select id, name from portfolio where owner_id = u.id order by created_at limit 1
    ) p on true
    left join lateral (
      select count(*)::int as properties
        from property where portfolio_id = p.id and deleted_at is null
    ) pc on true
    left join lateral (
      select count(*)::int as open_tasks
        from task t join property pr on pr.id = t.property_id
       where pr.portfolio_id = p.id and t.status not in ('done', 'cancelled')
    ) tc on true
   where u.agency_id = $1
     and u.account_role = 'owner'
     and u.id <> (select admin_user_id from agency where id = $1)
   order by u.created_at, u.email
`;

export async function listAgents(agencyId: string): Promise<AgencyAgent[]> {
  const rows = await query<AgentRow>(AGENT_QUERY, [agencyId]);
  return rows.map(mapAgent);
}

export async function loadAgent(agencyId: string, agentId: string): Promise<AgencyAgent> {
  const rows = await query<AgentRow>(AGENT_QUERY, [agencyId]);
  const found = rows.find((row) => row.id === agentId);
  if (!found) throw new NotFoundError('agent');
  return mapAgent(found);
}

/**
 * Create an agent's account and their workspace in one step. The account is
 * owned by the company, not self-registered: the email is real, the password is
 * issued by the admin and can be replaced at any time.
 */
export async function createAgent(input: {
  agencyId: string;
  name: string;
  email: string;
  password: string;
  portfolioName?: string;
}): Promise<AgencyAgent> {
  const name = input.name.trim();
  if (name.length === 0) throw new ValidationError('name is required', 'name');
  if (name.length > 120) throw new ValidationError('name is too long', 'name');

  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    throw new ValidationError('email is not a valid address', 'email');
  }
  const password = assertPasswordAcceptable(input.password);
  const hash = await hashPassword(password);

  const portfolioName = (input.portfolioName ?? '').trim() || `${name}'s workspace`;
  if (portfolioName.length > 120) {
    throw new ValidationError('workspace name is too long', 'portfolioName');
  }

  const agency = await queryOne<{ currency: string }>(
    'select currency from agency where id = $1',
    [input.agencyId]
  );
  if (!agency) throw new NotFoundError('agency');

  const agentId = await withTransaction(async (client) => {
    const duplicate = await client.query<{ id: string }>(
      'select id from app_user where lower(email) = lower($1)',
      [email]
    );
    if (duplicate.rows[0]) throw new ConflictError('that email is already in use');

    const created = await client.query<{ id: string }>(
      `insert into app_user (email, password_hash, display_name, is_verified,
                             onboarding_complete, account_role, agency_id)
       values ($1, $2, $3, true, true, 'owner', $4)
       returning id`,
      [email, hash, name, input.agencyId]
    );
    const id = created.rows[0]?.id;
    if (!id) throw new Error('agent account insert returned no row');

    await client.query(
      `insert into portfolio (name, currency, owner_id) values ($1, $2, $3)`,
      [portfolioName, agency.currency, id]
    );

    await client.query(
      `insert into agency_event (agency_id, actor_id, action, detail)
       values ($1, null, 'agent_created', $2::jsonb)`,
      [input.agencyId, JSON.stringify({ agentId: id, email, name })]
    );

    return id;
  });

  return loadAgent(input.agencyId, agentId);
}

/** Pausing an agent disables the login and ends every open session. */
export async function setAgentActive(
  agencyId: string,
  agentId: string,
  active: boolean
): Promise<AgencyAgent> {
  const row = await queryOne<{ id: string }>(
    `select u.id from app_user u
      join agency a on a.id = u.agency_id
     where u.id = $1 and u.agency_id = $2 and u.id <> a.admin_user_id`,
    [agentId, agencyId]
  );
  if (!row) throw new NotFoundError('agent');

  await query('update app_user set disabled = $2 where id = $1', [agentId, !active]);
  if (!active) await revokeAllSessions(agentId);

  await query(
    `insert into agency_event (agency_id, actor_id, action, detail)
     values ($1, null, $2, $3::jsonb)`,
    [agencyId, active ? 'agent_resumed' : 'agent_paused', JSON.stringify({ agentId })]
  );

  return loadAgent(agencyId, agentId);
}

/** Read-only totals across the agency's agents. Never writes, never merges ledgers. */
export async function agencyOverview(agencyId: string): Promise<AgencyOverview> {
  const agency = await queryOne<AgencyRow>(
    'select id, name, currency, admin_user_id from agency where id = $1',
    [agencyId]
  );
  if (!agency) throw new NotFoundError('agency');

  const agents = await listAgents(agencyId);
  const portfolioIds = agents.map((agent) => agent.portfolioId);

  const totals = await queryOne<{
    properties: number;
    stays_today: number;
    open_tasks: number;
    draft_statements: number;
    month_revenue_cents: number;
  }>(
    `select
       (select count(*)::int from property p
         where p.portfolio_id = any($1::uuid[]) and p.deleted_at is null) as properties,
       (select count(*)::int from booking b
          join property p on p.id = b.property_id
         where p.portfolio_id = any($1::uuid[]) and b.status = 'confirmed'
           and b.stay @> current_date) as stays_today,
       (select count(*)::int from task t
          join property p on p.id = t.property_id
         where p.portfolio_id = any($1::uuid[])
           and t.status not in ('done', 'cancelled')) as open_tasks,
       (select count(*)::int from statement s
         where s.portfolio_id = any($1::uuid[]) and s.status = 'draft') as draft_statements,
       (select coalesce(sum(b.gross_cents), 0)::bigint from booking b
          join property p on p.id = b.property_id
         where p.portfolio_id = any($1::uuid[])
           and b.status in ('confirmed', 'completed')
           and lower(b.stay) >= date_trunc('month', current_date)::date
           and lower(b.stay) < (date_trunc('month', current_date) + interval '1 month')::date
       ) as month_revenue_cents`,
    [portfolioIds]
  );

  return {
    agency: mapAgency(agency),
    totals: {
      agents: agents.length,
      properties: Number(totals?.properties ?? 0),
      staysToday: Number(totals?.stays_today ?? 0),
      openTasks: Number(totals?.open_tasks ?? 0),
      draftStatements: Number(totals?.draft_statements ?? 0),
      monthRevenueCents: Number(totals?.month_revenue_cents ?? 0),
    },
    agents,
  };
}
