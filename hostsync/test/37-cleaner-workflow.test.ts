/**
 * Field-worker accounts: a cleaner gets their own login, sees only assigned
 * work, and every step is attributed to them with photo proof.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool, query } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { addDays, todayUTC } from '../src/dates.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'FieldWorker123!';
let app: FastifyInstance;
let owner: ApiUser;
let workerEmail: string;
let workerCookie: string;
let memberId: string;
let taskId: string;
let otherTaskId: string;
let second: ApiUser;

interface Job {
  id: string;
  title: string;
  assignee: string | null;
  workspaceName?: string;
  status: string;
  checklist: Array<{ position: number; label: string; done: boolean }>;
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'STAFF');
  const property = await createProperty(app, owner, { name: 'Worker House' });

  const member = await app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Otieno Kefa', role: 'cleaner', phone: '+254700000777' },
  });
  assert.equal(member.statusCode, 201, member.body);
  memberId = (member.json() as { member: { id: string } }).member.id;

  workerEmail = `worker-${Date.now()}@example.test`;
  const account = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/worker-account`,
    headers: { cookie: owner.cookie },
    payload: { email: workerEmail, password: PASSWORD },
  });
  assert.equal(account.statusCode, 201, account.body);

  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: PASSWORD },
  });
  assert.equal(login.statusCode, 200, login.body);
  assert.equal((login.json() as { user: { accountRole: string } }).user.accountRole, 'cleaner');
  const token = login.cookies.find((entry) => entry.name === 'hs_session')?.value;
  assert.ok(token, 'the worker got a session');
  workerCookie = `hs_session=${token}`;

  const assigned = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Clean after checkout',
      date: addDays(todayUTC(), 2),
      windowStart: '11:00',
      windowEnd: '15:00',
      assignee: 'Otieno Kefa',
    },
  });
  assert.equal(assigned.statusCode, 201, assigned.body);
  taskId = (assigned.json() as { task: { id: string } }).task.id;

  const unassigned = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: { propertyId: property.id, kind: 'turnover', title: 'Not mine', date: todayUTC() },
  });
  assert.equal(unassigned.statusCode, 201, unassigned.body);
  otherTaskId = (unassigned.json() as { task: { id: string } }).task.id;
});

after(async () => {
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await deleteUser(workerEmail).catch(() => {});
  if (second) await deleteUser(second.email).catch(() => {});
  await closePool();
});

async function worker(
  method: 'GET' | 'POST',
  url: string,
  payload?: Record<string, unknown>
) {
  return app.inject({
    method,
    url,
    headers: { cookie: workerCookie },
    ...(payload === undefined ? {} : { payload }),
  });
}

test('a cleaner sees only assigned jobs and cannot reach the admin APIs', async () => {
  const jobs = await worker('GET', '/api/my-jobs');
  assert.equal(jobs.statusCode, 200, jobs.body);
  const body = jobs.json() as { worker: string; jobs: { columns: Array<{ tasks: Job[] }> } };
  assert.equal(body.worker, 'Otieno Kefa');
  const all = body.jobs.columns.flatMap((column) => column.tasks);
  assert.equal(all.length, 1, 'only the job assigned to this worker');
  assert.equal(all[0]?.id, taskId);
  assert.equal(all[0]?.title, 'Clean after checkout');

  for (const url of ['/api/portfolio', '/api/tasks', '/api/financials', '/api/team']) {
    const blocked = await worker('GET', url);
    assert.equal(blocked.statusCode, 403, `${url} is refused for a worker`);
  }

  const someoneElses = await worker('POST', `/api/tasks/${otherTaskId}/start`);
  assert.equal(someoneElses.statusCode, 403, 'a worker cannot touch an unassigned job');
});

test('start, checklist, photo and done are attributed to the worker', async () => {
  const started = await worker('POST', `/api/tasks/${taskId}/start`);
  assert.equal(started.statusCode, 200, started.body);

  const board = await worker('GET', '/api/my-jobs');
  const job = (board.json() as { jobs: { columns: Array<{ tasks: Job[] }> } }).jobs.columns
    .flatMap((column) => column.tasks)
    .find((entry) => entry.id === taskId);
  assert.ok(job, 'the job is visible');
  assert.equal(job?.status, 'in_progress');
  assert.equal(job?.checklist.length, 5);

  for (const check of job!.checklist) {
    const ticked = await worker('POST', `/api/tasks/${taskId}/checklist`, {
      position: check.position,
      done: true,
    });
    assert.equal(ticked.statusCode, 200, ticked.body);
  }

  const photo = await worker('POST', `/api/tasks/${taskId}/photos`, {
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    caption: 'Finished space',
    category: 'Kitchen',
  });
  assert.equal(photo.statusCode, 200, photo.body);

  for (const category of ['Bathroom', 'Bedroom', 'Living Room', 'Entrance', 'Final Overview']) {
    const more = await worker('POST', `/api/tasks/${taskId}/photos`, {
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      caption: category,
      category,
    });
    assert.equal(more.statusCode, 200, more.body);
  }

  const done = await worker('POST', `/api/tasks/${taskId}/complete`);
  assert.equal(done.statusCode, 200, done.body);
});

test('the manager can read the proof and the named audit trail', async () => {
  const workerProof = await worker('GET', `/api/tasks/${taskId}/proof`);
  assert.equal(workerProof.statusCode, 200, workerProof.body);

  const proofResponse = await app.inject({
    method: 'GET',
    url: `/api/tasks/${taskId}/proof`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(proofResponse.statusCode, 200, proofResponse.body);
  const proof = proofResponse.json() as {
    photos: Array<{ dataUrl: string; by: string | null; category: string | null }>;
    events: Array<{ action: string; by: string | null }>;
  };
  assert.equal(proof.photos.length, 6, 'six proof photos were saved');
  assert.ok(proof.photos.every((photo) => photo.by === 'Otieno Kefa'),
    'every photo is attributed to the worker');
  assert.equal(proof.photos[0]?.category, 'Kitchen');
  assert.match(proof.photos[0]!.dataUrl, /^data:image\/png;base64,/);

  const stored = await query<{ data_url: string | null; data: Buffer | null; mime_type: string | null }>(
    'select data_url, data, mime_type from task_photo where task_id = $1',
    [taskId]
  );
  assert.equal(stored[0]?.data_url, null, 'no base64 text is stored any more');
  assert.ok(stored[0]?.data, 'the decoded bytes are stored');
  assert.equal(stored[0]?.mime_type, 'image/png');
  const actions = proof.events.map((event) => event.action);
  assert.deepEqual(actions, ['start', 'check_checked', 'check_checked', 'check_checked',
    'check_checked', 'check_checked', 'photo_added', 'photo_added', 'photo_added',
    'photo_added', 'photo_added', 'photo_added', 'complete']);
  assert.ok(proof.events.every((event) => event.by === 'Otieno Kefa'), 'every step is attributed');
});

test('the roster says who has a login, and a manager can replace the password', async () => {
  const roster = await app.inject({
    method: 'GET',
    url: '/api/team',
    headers: { cookie: owner.cookie },
  });
  assert.equal(roster.statusCode, 200, roster.body);
  const mine = (roster.json() as {
    members: Array<{ id: string; hasAccount: boolean; loginEmail: string | null }>;
  }).members.find((member) => member.id === memberId);
  assert.equal(mine?.hasAccount, true, 'the roster shows the login exists');
  assert.equal(mine?.loginEmail, workerEmail, 'and which address it uses');

  const stranger = await app.inject({
    method: 'POST',
    url: '/api/team/00000000-0000-0000-0000-000000000000/worker-password',
    headers: { cookie: owner.cookie },
    payload: { password: 'Another123!' },
  });
  assert.equal(stranger.statusCode, 404, 'another portfolio cannot reset this login');

  const reset = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/worker-password`,
    headers: { cookie: owner.cookie },
    payload: { password: 'Replaced123!' },
  });
  assert.equal(reset.statusCode, 200, reset.body);

  const oldSession = await worker('GET', '/api/my-jobs');
  assert.equal(oldSession.statusCode, 401, 'a reset ends the old sessions');
  const oldPassword = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: PASSWORD },
  });
  assert.equal(oldPassword.statusCode, 422, 'the old password no longer works');
  const newPassword = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: 'Replaced123!' },
  });
  assert.equal(newPassword.statusCode, 200, newPassword.body);
});

test('pausing a person switches their login off, and resuming restores it', async () => {
  const paused = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/pause`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(paused.statusCode, 200, paused.body);

  const session = await worker('GET', '/api/my-jobs');
  assert.equal(session.statusCode, 401, 'the worker session ends when they are paused');
  const blocked = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: 'Replaced123!' },
  });
  assert.equal(blocked.statusCode, 403, 'and they cannot sign in again');

  const resumed = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/resume`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(resumed.statusCode, 200, resumed.body);
  const back = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: 'Replaced123!' },
  });
  assert.equal(back.statusCode, 200, back.body);
});

test('a shared cleaner works for two agencies with one login', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: 'Replaced123!' },
  });
  assert.equal(login.statusCode, 200, login.body);
  const cookie = `hs_session=${login.cookies.find((entry) => entry.name === 'hs_session')?.value}`;

  second = await signUp(app, mailer, 'SECOND AGENCY');
  const property = await createProperty(app, second, { name: 'Second Agency House' });

  const member = await app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: second.cookie },
    payload: { name: 'Otieno Kefa', role: 'cleaner', phone: '+254700000999' },
  });
  assert.equal(member.statusCode, 201, member.body);
  const memberId2 = (member.json() as { member: { id: string } }).member.id;

  const linked = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId2}/worker-link`,
    headers: { cookie: second.cookie },
    payload: { email: workerEmail },
  });
  assert.equal(linked.statusCode, 200, linked.body);
  assert.equal((linked.json() as { pending: boolean }).pending, true, 'linking is an invitation');

  // The cleaner accepts from their own session; no agent can silently bind.
  const invites = await app.inject({
    method: 'GET', url: '/api/my-invites', headers: { cookie },
  });
  const inviteId = (invites.json() as { invites: Array<{ id: string }> }).invites.at(-1)!.id;
  const accepted = await app.inject({
    method: 'POST', url: `/api/my-invites/${inviteId}/accept`, headers: { cookie },
  });
  assert.equal(accepted.statusCode, 200, accepted.body);

  const created = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: second.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Second agency job',
      date: addDays(todayUTC(), 3),
      assignee: 'Otieno Kefa',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const secondTaskId = (created.json() as { task: { id: string } }).task.id;

  const jobs = await app.inject({ method: 'GET', url: '/api/my-jobs', headers: { cookie } });
  assert.equal(jobs.statusCode, 200, jobs.body);
  const body = jobs.json() as {
    worker: string;
    workspaces: Array<{ name: string; workspace: string }>;
    jobs: { columns: Array<{ tasks: Job[] }> };
  };
  const all = body.jobs.columns.flatMap((column) => column.tasks);
  assert.ok(all.some((job) => job.title === 'Clean after checkout'), 'first agency job');
  assert.ok(all.some((job) => job.title === 'Second agency job'), 'second agency job');
  assert.equal(body.workspaces.length, 2, 'one login, two rosters');
  assert.equal(
    all.find((job) => job.title === 'Second agency job')?.workspaceName,
    'SECOND AGENCY'
  );

  const started = await app.inject({
    method: 'POST',
    url: `/api/tasks/${secondTaskId}/start`,
    headers: { cookie },
  });
  assert.equal(started.statusCode, 200, started.body);

  const other = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: second.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Not theirs in the second agency',
      date: addDays(todayUTC(), 4),
    },
  });
  const otherId = (other.json() as { task: { id: string } }).task.id;
  const refused = await app.inject({
    method: 'POST',
    url: `/api/tasks/${otherId}/start`,
    headers: { cookie },
  });
  assert.equal(refused.statusCode, 403, 'not assigned to them in that workspace');

  const pausedThere = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId2}/pause`,
    headers: { cookie: second.cookie },
  });
  assert.equal(pausedThere.statusCode, 200, pausedThere.body);
  const stillWorks = await app.inject({ method: 'GET', url: '/api/my-jobs', headers: { cookie } });
  assert.equal(stillWorks.statusCode, 200, 'pausing one roster does not kill the shared login');
  const afterPause = (stillWorks.json() as { jobs: { columns: Array<{ tasks: Job[] }> } }).jobs.columns
    .flatMap((column) => column.tasks);
  assert.ok(!afterPause.some((job) => job.id === secondTaskId), 'that agency’s jobs disappear');
  assert.ok(afterPause.some((job) => job.id === taskId), 'the other agency’s jobs remain');

  await app.inject({
    method: 'POST',
    url: `/api/team/${memberId2}/resume`,
    headers: { cookie: second.cookie },
  });
});
