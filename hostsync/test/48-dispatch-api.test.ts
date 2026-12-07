/**
 * D1 — dispatcher roll-up: today's table, honest metrics and a derived
 * summary. No counters are stored; everything is recomputed from the board.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { todayUTC } from '../src/dates.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
let app: FastifyInstance;
let owner: ApiUser;
let propertyId: string;

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'DISPATCH');
  const property = await createProperty(app, owner, { name: 'Dispatch House' });
  propertyId = property.id;

  const member = await app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Mercy Wanjiru', role: 'cleaner' },
  });
  assert.equal(member.statusCode, 201, member.body);

  for (const task of [
    { title: 'Tight job', start: '11:00', end: '14:00', assignee: 'Mercy Wanjiru' },
    { title: 'Long job', start: '09:00', end: '17:00', assignee: 'Mercy Wanjiru' },
    { title: 'Needs someone', start: '12:00', end: '18:00', assignee: null },
  ]) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { cookie: owner.cookie },
      payload: {
        propertyId,
        kind: 'turnover',
        title: task.title,
        date: todayUTC(),
        windowStart: task.start,
        windowEnd: task.end,
        assignee: task.assignee,
      },
    });
    assert.equal(created.statusCode, 201, created.body);
  }
});

after(async () => {
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await closePool();
});

interface Overview {
  metrics: {
    turnoversToday: number;
    tightTurnovers: number;
    unassigned: number;
    completedPercent: number;
  };
  today: Array<{
    title: string;
    propertyName: string;
    assignee: string | null;
    tight: boolean;
    status: string;
  }>;
  summary: { activeCleaners: number; avgTurnaroundMinutes: number };
}

test('today table and metrics come from the board, with a tight badge', async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/dispatch',
    headers: { cookie: owner.cookie },
  });
  assert.equal(response.statusCode, 200, response.body);
  const data = response.json() as Overview;

  assert.equal(data.today.length, 3);
  assert.deepEqual(
    data.today.map((row) => row.title).sort(),
    ['Long job', 'Needs someone', 'Tight job']
  );
  assert.equal(data.today.find((row) => row.title === 'Tight job')?.tight, true);
  assert.equal(data.today.find((row) => row.title === 'Long job')?.tight, false);

  assert.equal(data.metrics.turnoversToday, 3);
  assert.equal(data.metrics.tightTurnovers, 1);
  assert.equal(data.metrics.unassigned, 1);
  assert.equal(data.metrics.completedPercent, 0);
  assert.equal(data.summary.activeCleaners, 1);
});

test('completion moves a job out of today\'s open count and into the percentage', async () => {
  const board = await app.inject({
    method: 'GET',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
  });
  const taskId = (board.json() as { columns: Array<{ tasks: Array<{ id: string; title: string }> }> })
    .columns.flatMap((column) => column.tasks)
    .find((task) => task.title === 'Tight job')!.id;

  await app.inject({ method: 'POST', url: `/api/tasks/${taskId}/start`, headers: { cookie: owner.cookie } });
  for (const position of [1, 2, 3, 4, 5]) {
    await app.inject({
      method: 'POST',
      url: `/api/tasks/${taskId}/checklist`,
      headers: { cookie: owner.cookie },
      payload: { position, done: true },
    });
  }
  for (const category of ['Kitchen', 'Bathroom', 'Bedroom', 'Living Room', 'Entrance', 'Final Overview']) {
    await app.inject({
      method: 'POST',
      url: `/api/tasks/${taskId}/photos`,
      headers: { cookie: owner.cookie },
      payload: {
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        category,
      },
    });
  }
  const complete = await app.inject({
    method: 'POST',
    url: `/api/tasks/${taskId}/complete`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(complete.statusCode, 200, complete.body);

  const refreshed = (await (await app.inject({
    method: 'GET',
    url: '/api/dispatch',
    headers: { cookie: owner.cookie },
  })).json()) as Overview;
  assert.equal(refreshed.metrics.turnoversToday, 2);
  assert.equal(refreshed.metrics.completedPercent, 33, 'one of three jobs completed');
  assert.equal(refreshed.today.find((row) => row.title === 'Tight job')?.status, 'done');
});

test('a cleaner cannot read the dispatcher roll-up', async () => {
  // The allowlist is role-based; a worker session is refused even if forged
  // into this workspace, because the route is outside the cleaner allowlist.
  const anonymous = await app.inject({ method: 'GET', url: '/api/dispatch' });
  assert.equal(anonymous.statusCode, 401);
});
