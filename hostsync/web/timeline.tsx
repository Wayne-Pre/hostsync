import { useCallback, useEffect, useState } from 'react';
import { getJson, sendJson } from './client.ts';
import { useToast } from './toast.tsx';

/**
 * D3 — a visual dispatch board. The same tasks the column board holds are
 * laid out on today's timeline, with property rows and an assign panel that
 * shows how much work each available cleaner already has.
 */

interface TaskCard {
  id: string;
  kind: string;
  title: string;
  propertyId: string;
  propertyName: string;
  status: string;
  assignee: string | null;
  windowStart: string;
  windowEnd: string;
  checklistDone: number;
  checklistTotal: number;
}

interface Board {
  columns: Array<{ tasks: TaskCard[] }>;
}

interface Assignable {
  name: string;
  role: string;
  active: boolean;
}

interface DirectoryEntry {
  userId: string;
  name: string;
  homeArea: string | null;
  trusted: boolean;
  available: boolean;
  reliabilityPct: number;
  inMyRoster: boolean;
  openJobs: number;
  workspace: string | null;
}

const HOURS = Array.from({ length: 24 }, (_, index) => index);
const DAY_START = 6; // 06:00 – 22:00 is the useful working window
const DAY_END = 22;

function hourOf(iso: string): number {
  return new Date(iso).getHours() + new Date(iso).getMinutes() / 60;
}

function clockIso(date: string, hour: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCHours(Math.floor(hour), (hour % 1) * 60, 0, 0);
  return d.toISOString();
}

/** The timeline only shows today; property rows are stable across the day. */
export function Timeline() {
  const toast = useToast();
  const [board, setBoard] = useState<Board | null>(null);
  const [assignable, setAssignable] = useState<Assignable[]>([]);
  const [directory, setDirectory] = useState<DirectoryEntry[]>([]);
  const [areaFilter, setAreaFilter] = useState('');
  const [selected, setSelected] = useState<TaskCard | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    try {
      const [b, a, d] = await Promise.all([
        getJson<Board>('/api/tasks'),
        getJson<{ members: Assignable[] }>('/api/team/assignable'),
        getJson<{ cleaners: DirectoryEntry[] }>(`/api/cleaners${areaFilter ? `?area=${encodeURIComponent(areaFilter)}` : ''}`),
      ]);
      setBoard(b);
      setAssignable(a.members);
      setDirectory(d.cleaners);
      setSelected((current) =>
        current ? b.columns.flatMap((c) => c.tasks).find((t) => t.id === current.id) ?? null : null
      );
    } catch {
      toast('Could not load the timeline', 'error');
    }
  }, [toast, areaFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const tasks = board ? board.columns.flatMap((column) => column.tasks)
    .filter((task) => task.windowStart.slice(0, 10) === today)
    .sort((a, b) => a.windowStart.localeCompare(b.windowStart)) : [];
  const properties = [...new Map(tasks.map((task) => [task.propertyId, task.propertyName])).entries()];

  function loadFor(name: string): number {
    return tasks.filter((task) => task.assignee === name && task.status !== 'done').length;
  }

  async function inviteCleaner(entry: DirectoryEntry) {
    try {
      await sendJson('POST', '/api/cleaners/invite', { userId: entry.userId });
      toast(`Invitation sent to ${entry.name}`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not invite that cleaner', 'error');
    }
  }

  async function assign(task: TaskCard, name: string) {
    try {
      await sendJson('POST', `/api/tasks/${task.id}/assign`, { assignee: name || null });
      toast(name ? `Assigned to ${name}` : 'Unassigned');
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not assign that task', 'error');
    }
  }

  if (!board) return <p className="loading">Loading the timeline…</p>;

  return (
    <div className="timeline-wrap" data-testid="timeline-board">
      <div className="timeline-head">
        <h3>Today&apos;s dispatch timeline</h3>
        <p className="muted">Property rows · working hours {String(DAY_START).padStart(2, '0')}:00–{String(DAY_END).padStart(2, '0')}:00</p>
      </div>
      <div className="timeline-grid" data-testid="timeline-grid">
        <div className="timeline-axis">
          <span className="timeline-row-label" />
          {HOURS.filter((h) => h >= DAY_START && h <= DAY_END).map((h) => (
            <span className="timeline-hour" key={h}>{String(h).padStart(2, '0')}</span>
          ))}
        </div>
        {properties.length === 0 ? (
          <p className="board-empty">No work scheduled for today.</p>
        ) : properties.map(([id, name]) => (
          <div className="timeline-row" key={id} data-property={id}>
            <span className="timeline-row-label" title={name}>{name}</span>
            <div className="timeline-track">
              {HOURS.filter((h) => h >= DAY_START && h < DAY_END).map((h) => (
                <span className="timeline-cell" key={h} />
              ))}
              {tasks.filter((task) => task.propertyId === id).map((task) => {
                const start = Math.max(DAY_START, hourOf(task.windowStart));
                const end = Math.min(DAY_END, hourOf(task.windowEnd));
                const left = ((start - DAY_START) / (DAY_END - DAY_START)) * 100;
                const width = Math.max(2, ((end - start) / (DAY_END - DAY_START)) * 100);
                const status = task.status === 'done' ? 'done'
                  : task.status === 'in_progress' ? 'progress'
                    : task.assignee ? 'assigned' : 'unassigned';
                return (
                  <button
                    type="button"
                    key={task.id}
                    className={`timeline-block is-${status}`}
                    data-task={task.id}
                    data-status={status}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={() => setSelected(task)}
                  >
                    <span>{task.title}</span>
                    <small>{task.assignee ?? 'Needs assignment'}</small>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <aside className="timeline-panel" aria-label="Cleaner load">
        <h3>Available cleaners</h3>
        {assignable.length === 0 ? <p className="muted">No one available right now.</p> : (
          <ul className="timeline-cleaners" data-testid="assign-panel">
            {assignable.map((member) => (
              <li key={member.name} data-cleaner={member.name}>
                <strong>{member.name}</strong>
                <small>{loadFor(member.name)} open job{loadFor(member.name) === 1 ? '' : 's'}</small>
              </li>
            ))}
          </ul>
        )}

        <div className="timeline-find" data-testid="find-cleaner">
          <h3>Find a cleaner</h3>
          <p className="muted">Your roster and your agency&apos;s shared pool. Sorted by area, trust and current load.</p>
          <input
            type="search"
            placeholder="Filter by area, e.g. Karen"
            aria-label="Filter cleaners by area"
            data-testid="area-filter"
            value={areaFilter}
            onChange={(event) => setAreaFilter(event.target.value)}
          />
          {directory.length === 0 ? <p className="muted">No cleaners available yet.</p> : (
            <ul className="timeline-directory">
              {directory.map((entry) => (
                <li key={entry.userId} data-cleaner-id={entry.userId}>
                  <div>
                    <strong>{entry.name}{entry.trusted ? ' ✓' : ''}</strong>
                    <small>
                      {entry.homeArea ?? 'No area recorded'} · {entry.reliabilityPct}% reliability · {entry.openJobs} open
                      {entry.inMyRoster ? ' · on your team' : ` · ${entry.workspace ?? 'agency pool'}`}
                    </small>
                  </div>
                  {entry.inMyRoster ? (
                    <span className="timeline-onteam">On team</span>
                  ) : (
                    <button type="button" className="btn" data-testid="invite-cleaner" disabled={!entry.available} onClick={() => void inviteCleaner(entry)}>
                      {entry.available ? 'Invite' : 'Unavailable'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {selected ? (
        <section className="timeline-detail" data-testid="timeline-detail">
          <header>
            <h3>{selected.propertyName}</h3>
            <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>Close</button>
          </header>
          <p className="muted">{selected.title}</p>
          <dl>
            <dt>Checkout</dt><dd>{new Date(selected.windowStart).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' })}</dd>
            <dt>Next check-in</dt><dd>{new Date(selected.windowEnd).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' })}</dd>
            <dt>Window</dt><dd>{Math.round((Date.parse(selected.windowEnd) - Date.parse(selected.windowStart)) / 3_600_000 * 10) / 10} h</dd>
            <dt>Checks</dt><dd>{selected.checklistDone}/{selected.checklistTotal}</dd>
            <dt>Status</dt><dd>{selected.status.replace('_', ' ')}</dd>
          </dl>
          <label>
            Assign to
            <select value={selected.assignee ?? ''} onChange={(event) => void assign(selected, event.target.value)}>
              <option value="">Unassigned</option>
              {assignable.map((member) => <option key={member.name} value={member.name}>{member.name}</option>)}
            </select>
          </label>
        </section>
      ) : null}
    </div>
  );
}
