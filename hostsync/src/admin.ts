/**
 * Part 7 — the owner's control layer: who can sign up, who is waiting for
 * approval, and what the whole system actually contains. Read-only totals come
 * from the same tables the product uses; nothing is cached or invented.
 */
import { query, queryOne } from './db.ts';
import { ForbiddenError, NotFoundError, ValidationError } from './errors.ts';
import { normalizeEmail } from './auth/tokens.ts';

export type SignupMode = 'open' | 'approval' | 'invite';

export interface AdminUser {
  id: string;
  email: string;
  displayName: string | null;
  accountRole: string;
  isVerified: boolean;
  signupStatus: string;
  isSuperadmin: boolean;
  isDemo: boolean;
  disabled: boolean;
  createdAt: string;
  approvedAt: string | null;
  portfolios: number;
}

export interface AdminTotals {
  users: number;
  verified: number;
  pending: number;
  cleaners: number;
  agencies: number;
  portfolios: number;
  properties: number;
  bookings: number;
  openTasks: number;
  statements: number;
  postedRevenueCents: number;
}

export interface AdminOverview {
  policy: { mode: SignupMode };
  /** Real accounts and workspaces only. Demo rows are reported separately. */
  totals: AdminTotals;
  /** The seeded showcase, counted on its own so it can never inflate a real number. */
  demo: AdminTotals;
  signupsLast7Days: number;
  recent: AdminUser[];
}

export async function requireSuperadmin(userId: string): Promise<void> {
  const row = await queryOne<{ is_superadmin: boolean }>(
    'select is_superadmin from app_user where id = $1',
    [userId]
  );
  if (!row?.is_superadmin) throw new ForbiddenError('this area is for the system owner');
}

export async function isSuperadmin(userId: string): Promise<boolean> {
  const row = await queryOne<{ is_superadmin: boolean }>(
    'select is_superadmin from app_user where id = $1',
    [userId]
  );
  return Boolean(row?.is_superadmin);
}

export async function getPolicy(): Promise<{ mode: SignupMode }> {
  const row = await queryOne<{ mode: SignupMode }>(
    'select mode from signup_policy where singleton = true'
  );
  return { mode: row?.mode ?? 'open' };
}

export async function setPolicy(modeInput: unknown, userId: string): Promise<{ mode: SignupMode }> {
  const mode = String(modeInput ?? '');
  if (!['open', 'approval', 'invite'].includes(mode)) {
    throw new ValidationError('mode must be open, approval or invite', 'mode');
  }
  await query(
    `update signup_policy set mode = $1, updated_at = now(), updated_by = $2 where singleton = true`,
    [mode, userId]
  );
  return { mode: mode as SignupMode };
}

export async function isAllowedEmail(emailInput: string): Promise<boolean> {
  const email = normalizeEmail(emailInput);
  const row = await queryOne<{ email: string }>(
    'select email from signup_allowlist where lower(email) = lower($1)',
    [email]
  );
  return Boolean(row);
}

export async function listAllowlist(): Promise<Array<{ email: string; note: string | null; createdAt: string }>> {
  const rows = await query<{ email: string; note: string | null; created_at: Date }>(
    'select email, note, created_at from signup_allowlist order by created_at desc'
  );
  return rows.map((row) => ({ email: row.email, note: row.note, createdAt: row.created_at.toISOString() }));
}

export async function addAllowlist(emailInput: unknown, noteInput: unknown, userId: string) {
  const email = normalizeEmail(String(emailInput ?? ''));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('email is not valid', 'email');
  const note = typeof noteInput === 'string' && noteInput.trim() ? noteInput.trim().slice(0, 200) : null;
  await query(
    `insert into signup_allowlist (email, note, created_by)
     values ($1, $2, $3) on conflict (email) do update set note = excluded.note`,
    [email, note, userId]
  );
  return { email, note };
}

export async function removeAllowlist(emailInput: unknown): Promise<void> {
  await query('delete from signup_allowlist where lower(email) = lower($1)', [
    normalizeEmail(String(emailInput ?? '')),
  ]);
}

/** Promote by email — used by the CLI, the dispatch workflow and the env var. */
export async function promoteEmails(input: string[]): Promise<string[]> {
  const emails = input.map((entry) => normalizeEmail(entry)).filter(Boolean);
  if (emails.length === 0) return [];
  const rows = await query<{ email: string }>(
    `update app_user set is_superadmin = true
      where lower(email) = any($1::text[]) and is_verified = true
      returning email`,
    [emails]
  );
  return rows.map((row) => row.email);
}

async function userRows(limit?: number): Promise<AdminUser[]> {
  const rows = await query<{
    id: string; email: string; display_name: string | null; account_role: string;
    is_verified: boolean; signup_status: string; is_superadmin: boolean;
    is_demo: boolean;
    disabled: boolean; created_at: Date; approved_at: Date | null; portfolios: number;
  }>(
    `select u.id, u.email, u.display_name, u.account_role, u.is_verified,
            u.signup_status, u.is_superadmin, u.is_demo, u.disabled, u.created_at,
            u.approved_at,
            (select count(*)::int from portfolio p
              where p.owner_id = u.id and not p.is_demo) as portfolios
       from app_user u
      order by u.is_demo asc, u.created_at desc
      ${limit ? 'limit $1' : ''}`,
    limit ? [limit] : []
  );
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    accountRole: row.account_role,
    isVerified: row.is_verified,
    signupStatus: row.signup_status,
    isSuperadmin: row.is_superadmin,
    isDemo: row.is_demo,
    disabled: row.disabled,
    createdAt: row.created_at.toISOString(),
    approvedAt: row.approved_at?.toISOString() ?? null,
    portfolios: row.portfolios,
  }));
}

export async function listUsers(): Promise<AdminUser[]> {
  return userRows();
}

function numberOrZero(value: unknown): number {
  return Number(value ?? 0);
}

interface TotalsRow {
  users: number; verified: number; pending: number; cleaners: number;
  agencies: number; portfolios: number; properties: number; bookings: number;
  open_tasks: number; statements: number; revenue: string | number;
}

/**
 * One query, parameterised by the demo flag. Real and demo numbers are the same
 * definition, so they can never drift apart in what they count.
 */
async function totalsFor(demo: boolean): Promise<AdminTotals> {
  const row = await queryOne<TotalsRow>(
    `select
       (select count(*)::int from app_user where is_demo = $1) as users,
       (select count(*)::int from app_user where is_demo = $1 and is_verified) as verified,
       (select count(*)::int from app_user
         where is_demo = $1 and signup_status = 'pending') as pending,
       (select count(*)::int from app_user
         where is_demo = $1 and account_role = 'cleaner') as cleaners,
       (select count(*)::int from agency where is_demo = $1) as agencies,
       (select count(*)::int from portfolio where is_demo = $1) as portfolios,
       (select count(*)::int from property pr
          join portfolio pf on pf.id = pr.portfolio_id
         where pr.deleted_at is null and pf.is_demo = $1) as properties,
       (select count(*)::int from booking b
          join property pr on pr.id = b.property_id
          join portfolio pf on pf.id = pr.portfolio_id
         where pf.is_demo = $1) as bookings,
       (select count(*)::int from task t
          join property pr on pr.id = t.property_id
          join portfolio pf on pf.id = pr.portfolio_id
         where t.status not in ('done', 'cancelled') and pf.is_demo = $1) as open_tasks,
       (select count(*)::int from statement s
          join portfolio pf on pf.id = s.portfolio_id
         where pf.is_demo = $1) as statements,
       (select coalesce(sum(tx.amount_cents), 0) from transaction tx
          join portfolio pf on pf.id = tx.portfolio_id
         where tx.posted and tx.kind = 'credit' and tx.category = 'booking_revenue'
           and pf.is_demo = $1) as revenue`,
    [demo]
  );
  return {
    users: numberOrZero(row?.users),
    verified: numberOrZero(row?.verified),
    pending: numberOrZero(row?.pending),
    cleaners: numberOrZero(row?.cleaners),
    agencies: numberOrZero(row?.agencies),
    portfolios: numberOrZero(row?.portfolios),
    properties: numberOrZero(row?.properties),
    bookings: numberOrZero(row?.bookings),
    openTasks: numberOrZero(row?.open_tasks),
    statements: numberOrZero(row?.statements),
    postedRevenueCents: numberOrZero(row?.revenue),
  };
}

export async function overview(): Promise<AdminOverview> {
  const [policy, totals, demo, recent, last7] = await Promise.all([
    getPolicy(),
    totalsFor(false),
    totalsFor(true),
    // The recent list is the real queue; demo rows live on their own shelf.
    userRows(12).then((users) => users.filter((user) => !user.isDemo)),
    queryOne<{ count: number }>(
      `select count(*)::int as count from app_user
        where not is_demo and created_at > now() - interval '7 days'`
    ),
  ]);
  return {
    policy,
    totals,
    demo,
    signupsLast7Days: numberOrZero(last7?.count),
    recent,
  };
}

export async function setUserStatus(
  userId: string,
  status: 'approved' | 'rejected',
  actorId: string
): Promise<AdminUser> {
  if (!['approved', 'rejected'].includes(status)) throw new ValidationError('invalid status', 'status');
  const row = await queryOne<{ id: string }>(
    `update app_user set signup_status = $1, approved_at = now(), approved_by = $2
      where id = $3 returning id`,
    [status, actorId, userId]
  );
  if (!row) throw new NotFoundError('user');
  const users = await userRows();
  const found = users.find((entry) => entry.id === userId);
  if (!found) throw new NotFoundError('user');
  return found;
}

export async function setUserDisabled(userId: string, disabled: boolean): Promise<void> {
  await query('update app_user set disabled = $1 where id = $2', [disabled, userId]);
}
