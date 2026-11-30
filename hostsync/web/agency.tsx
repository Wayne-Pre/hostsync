import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, getJson, moneyCompact, sendJson } from './client.ts';
import { useToast } from './toast.tsx';

/**
 * Agency — the layer above agents' workspaces.
 *
 * Each agent has their own account and their own properties; the agency does
 * not share a portfolio. The admin creates the accounts and reads a roll-up.
 */

interface Agent {
  id: string;
  portfolioId: string;
  name: string;
  email: string;
  portfolioName: string;
  properties: number;
  openTasks: number;
  disabled: boolean;
}

interface AgencyProperty {
  id: string;
  name: string;
  portfolioId: string;
  agentName: string;
  frozenStatements: number;
}

interface Overview {
  agency: { id: string; name: string; currency: string };
  totals: {
    agents: number;
    properties: number;
    staysToday: number;
    openTasks: number;
    draftStatements: number;
    monthRevenueCents: number;
  };
  agents: Agent[];
  properties: AgencyProperty[];
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function suggestPassword(): string {
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (value) => ALPHABET[value % ALPHABET.length]).join('');
  return `${body.slice(0, 5)}-${body.slice(5)}`;
}

function suggestEmail(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return slug ? `${slug}@` : '';
}

interface Credentials {
  name: string;
  email: string;
  password: string;
}

export function AgencyScreen() {
  const toast = useToast();
  const [overview, setOverview] = useState<Overview | 'not-admin' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agencyName, setAgencyName] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: suggestPassword(), workspace: '' });
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [moving, setMoving] = useState<Record<string, string>>({});
  const [confirmMove, setConfirmMove] = useState<AgencyProperty | null>(null);

  const load = useCallback(async () => {
    try {
      setOverview(await getJson<Overview>('/api/agency'));
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) {
        setOverview('not-admin');
        setError(null);
        return;
      }
      setError('Could not load the agency.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createAgency(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await sendJson('POST', '/api/agency', { name: agencyName });
      // The shell reads its identity once at mount; reload so the Agency link
      // appears in the sidebar immediately after the agency exists.
      window.location.reload();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not create the agency', 'error');
    } finally {
      setBusy(false);
    }
  }

  function openAdd() {
    setForm({ name: '', email: '', password: suggestPassword(), workspace: '' });
    setAddOpen(true);
  }

  async function addAgent(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await sendJson('POST', '/api/agency/agents', {
        name: form.name,
        email: form.email,
        password: form.password,
        portfolioName: form.workspace || undefined,
      });
      setCredentials({ name: form.name, email: form.email.trim().toLowerCase(), password: form.password });
      setAddOpen(false);
      await load();
      toast(`${form.name.trim()} has a workspace`);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not add that agent', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(agent: Agent) {
    setBusy(true);
    try {
      await sendJson('POST', `/api/agency/agents/${agent.id}/${agent.disabled ? 'resume' : 'pause'}`);
      toast(agent.disabled ? `${agent.name} is active again` : `${agent.name} paused`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not change that agent', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function moveProperty(property: AgencyProperty, confirmed = false) {
    if (!overview || overview === 'not-admin') return;
    const toAgentId = moving[property.id];
    if (!toAgentId) return;
    setBusy(true);
    try {
      await sendJson('POST', `/api/agency/properties/${property.id}/transfer`, {
        toAgentId,
        confirm: confirmed,
      });
      const target = overview.agents.find((agent) => agent.id === toAgentId);
      toast(`${property.name} moved to ${target?.name ?? 'the agent'}`);
      setConfirmMove(null);
      setMoving((current) => ({ ...current, [property.id]: '' }));
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not move that property', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite(entry: Credentials) {
    const text = [
      `Hi ${entry.name.split(' ')[0]}, your HostSync account is ready.`,
      '',
      `Open: ${window.location.origin}/login`,
      `Email: ${entry.email}`,
      `Password: ${entry.password}`,
      '',
      'Your properties, bookings and jobs are already in your own workspace.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Message copied — send it on WhatsApp or SMS');
    } catch {
      toast('Could not copy; select the details and copy them by hand', 'error');
    }
  }

  if (error) {
    return (
      <p className="alert" role="alert">
        {error}
      </p>
    );
  }
  if (!overview) return <p className="loading">Loading the agency…</p>;

  if (overview === 'not-admin') {
    return (
      <div className="stack">
        <section className="panel" aria-labelledby="agency-pitch-title">
          <header className="panel-head">
            <h2 id="agency-pitch-title">One agency, one workspace per agent</h2>
            <p>
              You can run an agency from HostSync without anyone sharing a login. Create the agency
              once, then add each agent: they get their own account and only their own properties.
            </p>
          </header>
          <ol className="access-steps">
            <li>
              <span className="access-num">1</span>
              <div>
                <strong>Create your agency</strong>
                <p>This account becomes the agency admin. Your own workspace carries on unchanged.</p>
              </div>
            </li>
            <li>
              <span className="access-num">2</span>
              <div>
                <strong>Add agents</strong>
                <p>You choose their email and password. Each gets an empty workspace you can fill.</p>
              </div>
            </li>
            <li>
              <span className="access-num">3</span>
              <div>
                <strong>See the whole portfolio</strong>
                <p>One roll-up across every agent — properties, stays today, open jobs and revenue.</p>
              </div>
            </li>
          </ol>
        </section>
        <section className="panel" aria-labelledby="create-agency-title">
          <header className="panel-head">
            <h2 id="create-agency-title">Create your agency</h2>
          </header>
          <form className="dialog-form" onSubmit={(event) => void createAgency(event)}>
            <div className="field">
              <label htmlFor="agency-name">Agency name</label>
              <input
                id="agency-name"
                data-testid="agency-name"
                required
                maxLength={120}
                placeholder="e.g. SmartEdge Property Group"
                value={agencyName}
                onChange={(event) => setAgencyName(event.target.value)}
              />
            </div>
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary" data-testid="create-agency-button" disabled={busy}>
                Create agency
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      <section className="panel" aria-labelledby="agency-name-title">
        <header className="panel-head panel-head-row">
          <div>
            <h2 id="agency-name-title">{overview.agency.name}</h2>
            <p>
              {overview.totals.agents} agents · each with their own account and properties. The
              roll-up below is read-only.
            </p>
          </div>
        </header>
        <div className="kpis" data-testid="agency-totals">
          <div className="kpi">
            <span className="kpi-label">Agents</span>
            <strong className="kpi-value">{overview.totals.agents}</strong>
          </div>
          <div className="kpi">
            <span className="kpi-label">Properties</span>
            <strong className="kpi-value">{overview.totals.properties}</strong>
          </div>
          <div className="kpi">
            <span className="kpi-label">Stays today</span>
            <strong className="kpi-value">{overview.totals.staysToday}</strong>
          </div>
          <div className="kpi">
            <span className="kpi-label">Open jobs</span>
            <strong className="kpi-value">{overview.totals.openTasks}</strong>
          </div>
          <div className="kpi">
            <span className="kpi-label">Draft statements</span>
            <strong className="kpi-value">{overview.totals.draftStatements}</strong>
          </div>
          <div className="kpi">
            <span className="kpi-label">Revenue this month</span>
            <strong className="kpi-value">{moneyCompact(overview.totals.monthRevenueCents, overview.agency.currency)}</strong>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="agents-title">
        <header className="panel-head panel-head-row">
          <div>
            <h2 id="agents-title">Agents</h2>
            <p>Accounts are issued by the agency, not self-registered.</p>
          </div>
          <button type="button" className="btn btn-primary" data-testid="add-agent-button" onClick={openAdd}>
            + Add agent
          </button>
        </header>
        <ul className="roster" data-testid="agents-list">
          {overview.agents.map((agent) => (
            <li className={`roster-row${agent.disabled ? ' is-paused' : ''}`} key={agent.id} data-testid="agent-row">
              <span className="roster-avatar" aria-hidden="true">
                {agent.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="roster-who">
                <strong>{agent.name}</strong>
                <small>
                  {agent.email} · {agent.portfolioName}
                </small>
                <span className="access-badge">
                  {agent.properties} properties · {agent.openTasks} open jobs
                </span>
              </div>
              <div className="roster-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  data-testid="toggle-agent"
                  disabled={busy}
                  onClick={() => void toggle(agent)}
                >
                  {agent.disabled ? 'Resume' : 'Pause'}
                </button>
              </div>
            </li>
          ))}
        </ul>
        {overview.agents.length === 0 ? (
          <p className="muted">No agents yet. Add one to give them their own workspace.</p>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="properties-title">
        <header className="panel-head">
          <h2 id="properties-title">Properties</h2>
          <p>
            The agency owns the client. Move a property to another agent when they take over —
            bookings and jobs follow it. Settled money stays where it was billed.
          </p>
        </header>
        <ul className="roster" data-testid="agency-properties">
          {overview.properties.map((property) => (
            <li className="roster-row" key={property.id} data-testid="agency-property">
              <div className="roster-who">
                <strong>{property.name}</strong>
                <small>Managed by {property.agentName}</small>
                {property.frozenStatements > 0 ? (
                  <span className="access-badge" data-testid="frozen-warning">
                    {property.frozenStatements} settled statement
                    {property.frozenStatements === 1 ? '' : 's'} — history stays with {property.agentName}
                  </span>
                ) : null}
              </div>
              <div className="roster-actions">
                <label className="sr-only" htmlFor={`move-${property.id}`}>
                  Move {property.name} to
                </label>
                <select
                  id={`move-${property.id}`}
                  data-testid="move-select"
                  value={moving[property.id] ?? ''}
                  onChange={(event) =>
                    setMoving((current) => ({ ...current, [property.id]: event.target.value }))
                  }
                >
                  <option value="">Move to…</option>
                  {overview.agents
                    .filter((agent) => agent.portfolioId !== property.portfolioId)
                    .map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  data-testid="move-property"
                  disabled={busy || !moving[property.id]}
                  onClick={() => {
                    if (property.frozenStatements > 0) setConfirmMove(property);
                    else void moveProperty(property);
                  }}
                >
                  Move
                </button>
              </div>
            </li>
          ))}
        </ul>
        {overview.properties.length === 0 ? (
          <p className="muted">No properties in any agent workspace yet.</p>
        ) : null}
      </section>

      {confirmMove ? (
        <>
          <div className="sheet-overlay" onClick={() => setConfirmMove(null)} />
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="confirm-move-title" data-testid="confirm-move">
            <div className="dialog-head">
              <h2 className="dialog-title" id="confirm-move-title">
                Move {confirmMove.name} anyway?
              </h2>
              <button type="button" className="btn btn-ghost" aria-label="Close" onClick={() => setConfirmMove(null)}>
                ✕
              </button>
            </div>
            <div className="dialog-form">
              <p className="muted">
                This property has {confirmMove.frozenStatements} settled statement
                {confirmMove.frozenStatements === 1 ? '' : 's'}. The property and its jobs will move,
                but the ledger and statements stay in {confirmMove.agentName}'s workspace. No
                settled number is changed. This decision is recorded in the agency audit trail.
              </p>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid="confirm-move-anyway"
                  disabled={busy}
                  onClick={() => void moveProperty(confirmMove, true)}
                >
                  Move with history retained
                </button>
                <button type="button" className="btn" onClick={() => setConfirmMove(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {credentials ? (
        <>
          <div className="sheet-overlay" onClick={() => setCredentials(null)} />
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="agent-creds-title" data-testid="credentials">
            <div className="dialog-head">
              <h2 className="dialog-title" id="agent-creds-title">
                Account created
              </h2>
              <button type="button" className="btn btn-ghost" aria-label="Close" onClick={() => setCredentials(null)}>
                ✕
              </button>
            </div>
            <div className="dialog-form">
              <p className="muted">Send these to {credentials.name}. You can pause this account at any time.</p>
              <div className="creds">
                <div>
                  <span>Sign-in page</span>
                  <code>{window.location.origin}/login</code>
                </div>
                <div>
                  <span>Email</span>
                  <code>{credentials.email}</code>
                </div>
                <div>
                  <span>Password</span>
                  <code>{credentials.password}</code>
                </div>
              </div>
              <div className="dialog-actions">
                <button type="button" className="btn btn-primary" data-testid="copy-invite" onClick={() => void copyInvite(credentials)}>
                  Copy message for WhatsApp
                </button>
                <button type="button" className="btn" onClick={() => setCredentials(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {addOpen ? (
        <>
          <div className="sheet-overlay" onClick={() => setAddOpen(false)} />
          <div className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="add-agent-title">
            <div className="dialog-head">
              <h2 className="dialog-title" id="add-agent-title">
                Add an agent
              </h2>
              <button type="button" className="btn btn-ghost" aria-label="Close" onClick={() => setAddOpen(false)}>
                ✕
              </button>
            </div>
            <form className="dialog-form" onSubmit={(event) => void addAgent(event)}>
              <div className="field">
                <label htmlFor="agent-name">Full name</label>
                <input
                  id="agent-name"
                  data-testid="agent-name"
                  required
                  value={form.name}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      name: event.target.value,
                      email: form.email || suggestEmail(event.target.value),
                    })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="agent-email">Email they sign in with</label>
                <input
                  id="agent-email"
                  data-testid="agent-email"
                  type="email"
                  required
                  autoComplete="off"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="agent-password">Password</label>
                <input
                  id="agent-password"
                  data-testid="agent-password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                />
                <p className="field-hint">Suggested and easy to read out. Send it through the dialog after saving.</p>
              </div>
              <div className="field">
                <label htmlFor="agent-workspace">Workspace name (optional)</label>
                <input
                  id="agent-workspace"
                  data-testid="agent-workspace"
                  value={form.workspace}
                  onChange={(event) => setForm({ ...form, workspace: event.target.value })}
                />
              </div>
              <div className="dialog-actions">
                <button type="submit" className="btn btn-primary" data-testid="create-agent" disabled={busy}>
                  Create account
                </button>
                <button type="button" className="btn" onClick={() => setAddOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </>
      ) : null}
    </div>
  );
}
