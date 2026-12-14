import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getJson, money, sendJson } from './client.ts';
import { useToast } from './toast.tsx';

/**
 * S-04 — the system owner's console.
 *
 * This page answers three questions the owner actually has: how many people
 * are using the system, who is waiting to get in, and which door is open.
 * Nothing here is decorative — every number is a count of real rows.
 */

interface AdminUser {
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

interface Totals {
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

interface Overview {
  policy: { mode: 'open' | 'approval' | 'invite' };
  totals: Totals;
  demo: Totals;
  signupsLast7Days: number;
  recent: AdminUser[];
}

interface AllowEntry {
  email: string;
  note: string | null;
  createdAt: string;
}

const MODES: Array<{ value: 'open' | 'approval' | 'invite'; label: string; body: string }> = [
  {
    value: 'open',
    label: 'Open',
    body: 'Anyone with a working email can sign up and start immediately. Use this while you are testing.',
  },
  {
    value: 'approval',
    label: 'Approval',
    body: 'People can register and verify, but cannot sign in until you approve them here.',
  },
  {
    value: 'invite',
    label: 'Invite only',
    body: 'Registration is refused unless the email is on the allowlist below. The strictest door.',
  },
];

const STATUS_TONE: Record<string, string> = {
  approved: 'ok',
  pending: 'warn',
  rejected: 'danger',
};

function when(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function Admin() {
  const toast = useToast();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [allow, setAllow] = useState<AllowEntry[]>([]);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // The default view is real accounts. Demo rows exist for showing the product
  // and are never counted above, but the owner can still open the shelf.
  const [showDemo, setShowDemo] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextOverview, userList, allowList] = await Promise.all([
        getJson<Overview>('/api/admin/overview'),
        getJson<{ users: AdminUser[] }>('/api/admin/users'),
        getJson<{ entries: AllowEntry[] }>('/api/admin/allowlist'),
      ]);
      setOverview(nextOverview);
      setUsers(userList.users);
      setAllow(allowList.entries);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the console');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setMode(mode: 'open' | 'approval' | 'invite') {
    setBusy(`mode:${mode}`);
    try {
      await sendJson('PATCH', '/api/admin/policy', { mode });
      toast(`Signups are now ${mode === 'invite' ? 'invite-only' : mode}`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not change the policy');
    } finally {
      setBusy(null);
    }
  }

  async function decide(user: AdminUser, action: 'approve' | 'reject') {
    setBusy(`${action}:${user.id}`);
    try {
      await sendJson('POST', `/api/admin/users/${user.id}/${action}`);
      toast(action === 'approve' ? `${user.email} approved` : `${user.email} rejected`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'That did not work');
    } finally {
      setBusy(null);
    }
  }

  async function toggleDisabled(user: AdminUser) {
    const action = user.disabled ? 'enable' : 'disable';
    setBusy(`${action}:${user.id}`);
    try {
      await sendJson('POST', `/api/admin/users/${user.id}/${action}`);
      toast(user.disabled ? `${user.email} can sign in again` : `${user.email} is suspended`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'That did not work');
    } finally {
      setBusy(null);
    }
  }

  async function addAllow(event: FormEvent) {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy('allow:add');
    try {
      await sendJson('POST', '/api/admin/allowlist', { email: email.trim(), note: note.trim() || null });
      setEmail('');
      setNote('');
      toast('Address allowed');
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not add that address');
    } finally {
      setBusy(null);
    }
  }

  async function removeAllow(entry: AllowEntry) {
    setBusy(`allow:${entry.email}`);
    try {
      await sendJson('DELETE', `/api/admin/allowlist/${encodeURIComponent(entry.email)}`);
      toast('Address removed');
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not remove that address');
    } finally {
      setBusy(null);
    }
  }

  const pending = users.filter((user) => user.signupStatus === 'pending' && !user.isDemo);
  const demoUsers = users.filter((user) => user.isDemo);
  const visibleUsers = showDemo ? users : users.filter((user) => !user.isDemo);
  const mode = overview?.policy.mode ?? 'open';

  return (
    <div className="admin">
      <header className="admin-bar">
        <a className="brand" href="/">
          <img className="brand-mark" src="/assets/logo.jpeg" alt="" aria-hidden="true" />
          HostSync
        </a>
        <span className="admin-badge">SYSTEM OWNER</span>
        <nav className="admin-bar-actions">
          <a className="btn btn-ghost" href="/dashboard">
            Open workspace
          </a>
          <form method="post" action="/auth/logout">
            <button className="btn btn-ghost" type="submit">
              Sign out
            </button>
          </form>
        </nav>
      </header>

      <main className="admin-body">
        <div className="admin-head">
          <p className="eyebrow">Control room</p>
          <h1>Who is using HostSync</h1>
          <p className="section-sub">
            Live counts from the production database. Nothing is cached, sampled or estimated.
          </p>
        </div>

        {error ? (
          <div className="notice notice-danger" role="alert">
            {error}
          </div>
        ) : null}

        {loading && !overview ? (
          <p className="muted">Reading the database…</p>
        ) : overview ? (
          <>
            {mode === 'open' ? (
              <div className="notice notice-warn" role="status">
                <strong>The door is open.</strong> Anyone with a working email can create an
                account and use the system without you seeing them first. Switch to{' '}
                <button
                  type="button"
                  className="link-inline"
                  onClick={() => void setMode('approval')}
                  disabled={busy !== null}
                >
                  Approval
                </button>{' '}
                when you are ready to decide who joins.
              </div>
            ) : null}
            <section className="admin-totals" aria-label="System totals">
              <div className="admin-total admin-total-lead">
                <strong>{overview.totals.users}</strong>
                <span>real accounts</span>
                <em>+{overview.signupsLast7Days} in the last 7 days</em>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.verified}</strong>
                <span>email verified</span>
              </div>
              <div className="admin-total">
                <strong className={overview.totals.pending > 0 ? 'tone-warn' : ''}>
                  {overview.totals.pending}
                </strong>
                <span>waiting for you</span>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.portfolios}</strong>
                <span>workspaces</span>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.properties}</strong>
                <span>properties</span>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.bookings}</strong>
                <span>stays booked</span>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.openTasks}</strong>
                <span>open jobs</span>
              </div>
              <div className="admin-total">
                <strong>{overview.totals.cleaners}</strong>
                <span>cleaner logins</span>
              </div>
              <div className="admin-total">
                <strong>{money(overview.totals.postedRevenueCents)}</strong>
                <span>posted revenue</span>
              </div>
            </section>

            {overview.demo.users > 0 ? (
              <div className="demo-note" role="note">
                <div>
                  <strong>Demo data is kept separate.</strong>
                  <span>
                    The seeded showcase is excluded from every number above —{' '}
                    {overview.demo.users} accounts, {overview.demo.properties} properties,{' '}
                    {overview.demo.bookings} stays, {overview.demo.openTasks} open jobs,{' '}
                    {money(overview.demo.postedRevenueCents)} revenue. It appears only in the
                    demo shelf below.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setShowDemo((value) => !value)}
                  aria-pressed={showDemo}
                >
                  {showDemo ? 'Hide demo accounts' : `Show demo accounts (${demoUsers.length})`}
                </button>
              </div>
            ) : null}

            <section className="admin-gate" aria-labelledby="gate-title">
              <div className="admin-section-head">
                <div>
                  <p className="eyebrow">The door</p>
                  <h2 id="gate-title">Who may sign up</h2>
                </div>
                <p className="admin-current">
                  Current: <strong>{MODES.find((entry) => entry.value === mode)?.label}</strong>
                </p>
              </div>
              <div className="mode-grid">
                {MODES.map((entry) => (
                  <button
                    key={entry.value}
                    type="button"
                    className={`mode-card${mode === entry.value ? ' is-active' : ''}`}
                    onClick={() => void setMode(entry.value)}
                    disabled={busy !== null || mode === entry.value}
                    aria-pressed={mode === entry.value}
                  >
                    <span className="mode-name">{entry.label}</span>
                    <span className="mode-body">{entry.body}</span>
                    {mode === entry.value ? <span className="mode-flag">Active</span> : null}
                  </button>
                ))}
              </div>

              <div className="allow-block">
                <h3>Allowlist {mode === 'invite' ? '(the only way in)' : '(always allowed)'}</h3>
                <form className="allow-form" onSubmit={addAllow}>
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@company.com"
                    aria-label="Email to allow"
                    required
                  />
                  <input
                    type="text"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Note (optional)"
                    aria-label="Note"
                  />
                  <button className="btn btn-primary" type="submit" disabled={busy !== null}>
                    Allow
                  </button>
                </form>
                {allow.length ? (
                  <ul className="allow-list">
                    {allow.map((entry) => (
                      <li key={entry.email}>
                        <span>{entry.email}</span>
                        {entry.note ? <em>{entry.note}</em> : null}
                        <button
                          type="button"
                          className="link-danger"
                          onClick={() => void removeAllow(entry)}
                          disabled={busy !== null}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No addresses allowed yet.</p>
                )}
              </div>
            </section>

            <section className="admin-queue" aria-labelledby="queue-title">
              <div className="admin-section-head">
                <div>
                  <p className="eyebrow">Waiting</p>
                  <h2 id="queue-title">Approval queue</h2>
                </div>
                <p className="admin-current">
                  {pending.length === 0 ? 'Nothing waiting' : `${pending.length} waiting`}
                </p>
              </div>
              {pending.length === 0 ? (
                <p className="muted">
                  Nobody is waiting. New signups appear here when the door is set to Approval.
                </p>
              ) : (
                <ul className="queue-list">
                  {pending.map((user) => (
                    <li key={user.id}>
                      <div>
                        <strong>{user.displayName ?? user.email}</strong>
                        <span>{user.email}</span>
                        <em>
                          signed up {when(user.createdAt)} ·{' '}
                          {user.isVerified ? 'email verified' : 'email not verified'}
                        </em>
                      </div>
                      <div className="queue-actions">
                        <button
                          className="btn btn-primary"
                          type="button"
                          onClick={() => void decide(user, 'approve')}
                          disabled={busy !== null}
                        >
                          Approve
                        </button>
                        <button
                          className="btn btn-ghost"
                          type="button"
                          onClick={() => void decide(user, 'reject')}
                          disabled={busy !== null}
                        >
                          Reject
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="admin-users" aria-labelledby="users-title">
              <div className="admin-section-head">
                <div>
                  <p className="eyebrow">Everyone</p>
                  <h2 id="users-title">Accounts</h2>
                </div>
                <p className="admin-current">
                  {visibleUsers.length} shown{showDemo ? ' (real + demo)' : ' · demo hidden'}
                </p>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Workspaces</th>
                      <th>Joined</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUsers.map((user) => (
                      <tr
                        key={user.id}
                        className={user.disabled ? 'is-disabled' : undefined}
                        data-demo={user.isDemo ? 'true' : undefined}
                      >
                        <td>
                          <strong>{user.displayName ?? '—'}</strong>
                          <span>{user.email}</span>
                          {user.isSuperadmin ? <em className="tag-owner">OWNER</em> : null}
                          {user.isDemo ? <em className="tag-demo">DEMO</em> : null}
                        </td>
                        <td>{user.accountRole}</td>
                        <td>
                          <span className={`pill pill-${STATUS_TONE[user.signupStatus] ?? 'ok'}`}>
                            {user.disabled ? 'suspended' : user.signupStatus}
                          </span>
                          {user.isVerified ? null : <em>unverified</em>}
                        </td>
                        <td>{user.portfolios}</td>
                        <td>{when(user.createdAt)}</td>
                        <td className="admin-row-actions">
                          {user.signupStatus === 'pending' ? (
                            <button
                              className="btn btn-ghost btn-xs"
                              type="button"
                              onClick={() => void decide(user, 'approve')}
                              disabled={busy !== null}
                            >
                              Approve
                            </button>
                          ) : null}
                          {user.isSuperadmin ? null : (
                            <button
                              className="link-danger"
                              type="button"
                              onClick={() => void toggleDisabled(user)}
                              disabled={busy !== null}
                            >
                              {user.disabled ? 'Restore' : 'Suspend'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
