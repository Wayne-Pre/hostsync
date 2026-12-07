/**
 * Dispatcher-facing numbers for today's work. Everything is derived from the
 * same board the manager already uses — no second source of truth, no manual
 * counters, no invented percentages.
 */
import { query } from './db.ts';
import { loadBoard } from './operations.ts';
import type { TaskCard } from './operations.ts';

export interface DispatchRow {
  id: string;
  title: string;
  propertyName: string;
  checkout: string;
  checkin: string;
  assignee: string | null;
  status: string;
  column: string;
  tight: boolean;
  checklistDone: number;
  checklistTotal: number;
  workspaceName?: string;
}

export interface DispatchOverview {
  metrics: {
    turnoversToday: number;
    tightTurnovers: number;
    unassigned: number;
    completedPercent: number;
  };
  today: DispatchRow[];
  summary: {
    activeCleaners: number;
    avgTurnaroundMinutes: number;
  };
}

const TIGHT_MS = 270 * 60_000;

function tight(task: TaskCard): boolean {
  return Date.parse(task.windowEnd) - Date.parse(task.windowStart) < TIGHT_MS;
}

/** Read-only roll-up of a workspace's work for the dispatcher. */
export async function dispatchOverview(
  portfolioId: string,
  today: string,
  workspaceName?: string
): Promise<DispatchOverview> {
  const board = await loadBoard(portfolioId, today);
  const tasks = board.columns.flatMap((column) => column.tasks);
  const open = tasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');
  const due = tasks.filter((task) => task.windowStart.slice(0, 10) === today);
  const openDue = due.filter((task) => task.status !== 'done');
  const completedDue = due.filter((task) => task.status === 'done').length;
  const totalForPercent = openDue.length + completedDue;

  const rows: DispatchRow[] = due.map((task) => ({
    id: task.id,
    title: task.title,
    propertyName: task.propertyName,
    checkout: task.windowStart,
    checkin: task.windowEnd,
    assignee: task.assignee,
    status: task.status,
    column: task.column,
    tight: tight(task),
    checklistDone: task.checklistDone,
    checklistTotal: task.checklistTotal,
    ...(task.workspaceName || workspaceName
      ? { workspaceName: task.workspaceName ?? workspaceName }
      : {}),
  }));

  const active = await query<{ name: string; active: boolean }>(
    'select name, active from team_member where portfolio_id = $1',
    [portfolioId]
  );
  const activeNames = new Set(active.filter((entry) => entry.active).map((entry) => entry.name));
  const activeCleaners = new Set(
    open.map((task) => task.assignee).filter((name): name is string => !!name && activeNames.has(name))
  ).size;

  const durations = await query<{ minutes: number }>(
    `select coalesce(avg(extract(epoch from (t.completed_at - t.started_at)) / 60), 0)::float as minutes
       from task t join property p on p.id = t.property_id
      where p.portfolio_id = $1 and t.status = 'done'
        and t.started_at is not null and t.completed_at is not null`,
    [portfolioId]
  );

  return {
    metrics: {
      turnoversToday: openDue.length,
      tightTurnovers: openDue.filter(tight).length,
      unassigned: open.filter((task) => !task.assignee).length,
      completedPercent: totalForPercent
        ? Math.round((completedDue / totalForPercent) * 100)
        : 0,
    },
    today: rows,
    summary: {
      activeCleaners,
      avgTurnaroundMinutes: Math.round(durations[0]?.minutes ?? 0),
    },
  };
}
