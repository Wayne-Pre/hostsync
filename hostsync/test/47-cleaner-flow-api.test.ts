/**
 * C1 — the API behind the cleaner's guided flow: one-job detail, six proof
 * slots, issues, and the completion guard that makes the slots real.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { addDays, todayUTC } from '../src/dates.ts';
import { REQUIRED_PHOTO_CATEGORIES } from '../src/operations.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'GuidedFlow123!';
const IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7ZkAAAAASUVORK5CYII=';

let app: FastifyInstance;
let owner: ApiUser;
let workerEmail: string;
let workerCookie: string;
let taskId: string;
let otherTaskId: string;

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'GUIDE');
  const configured = await app.inject({
    method: 'PATCH',
    url: '/api/portfolio/settings',
    headers: { cookie: owner.cookie },
    payload: { businessPhone: '+254 700 000 111' },
  });
  assert.equal(configured.statusCode, 200, configured.body);
  const property = await createProperty(app, owner, { name: 'Guided House' });

  const member = await app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Mercy Wanjiru', role: 'cleaner', phone: '+254700000444' },
  });
  assert.equal(member.statusCode, 201, member.body);
  const memberId = (member.json() as { member: { id: string } }).member.id;

  workerEmail = `guided-${Date.now()}@example.test`;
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
  const token = login.cookies.find((entry) => entry.name === 'hs_session')?.value;
  assert.ok(token);
  workerCookie = `hs_session=${token}`;

  const created = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Guided turnover',
      date: addDays(todayUTC(), 1),
      windowStart: '11:00',
      windowEnd: '15:00',
      assignee: 'Mercy Wanjiru',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  taskId = (created.json() as { task: { id: string } }).task.id;

  const other = await app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Somebody else',
      date: addDays(todayUTC(), 1),
    },
  });
  assert.equal(other.statusCode, 201, other.body);
  otherTaskId = (other.json() as { task: { id: string } }).task.id;
});

after(async () => {
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await deleteUser(workerEmail).catch(() => {});
  await closePool();
});

function worker(method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) {
  return app.inject({
    method,
    url,
    headers: { cookie: workerCookie },
    ...(payload === undefined ? {} : { payload }),
  });
}

interface Detail {
  job: {
    id: string;
    title: string;
    status: string;
    propertyAddress: string | null;
    workspaceName: string;
    tight: boolean;
    checklist: Array<{ done: boolean }>;
    requiredPhotos: Array<{ category: string; done: boolean }>;
    photoDone: number;
    photoTotal: number;
    startedAt: string | null;
    completedAt: string | null;
  };
  proof: {
    photos: Array<{ category: string | null }>;
    issues: Array<{ body: string }>;
    events: Array<{ action: string }>;
  };
  dispatcherPhone: string | null;
}

test('the one-job view carries the window, checklist, six slots and access info', async () => {
  const response = await worker('GET', `/api/my-jobs/${taskId}`);
  assert.equal(response.statusCode, 200, response.body);
  const detail = response.json() as Detail;
  assert.equal(detail.job.title, 'Guided turnover');
  assert.equal(detail.job.tight, true, 'a four-hour window is a tight turnover');
  assert.equal(detail.job.checklist.length, 5);
  assert.deepEqual(
    detail.job.requiredPhotos.map((entry) => entry.category),
    [...REQUIRED_PHOTO_CATEGORIES]
  );
  assert.equal(detail.job.photoDone, 0);
  assert.equal(detail.job.startedAt, null);
  assert.ok(detail.dispatcherPhone);
  assert.equal(detail.proof.issues.length, 0);

  const foreign = await worker('GET', `/api/my-jobs/${otherTaskId}`);
  assert.equal(foreign.statusCode, 403, 'another worker’s job is refused');
  const asOwner = await app.inject({
    method: 'GET',
    url: `/api/my-jobs/${taskId}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(asOwner.statusCode, 403, 'the office screen cannot use the worker API');
});

test('a photo fills a named slot and an issue is recorded with the proof', async () => {
  const sent = await worker('POST', `/api/tasks/${taskId}/photos`, {
    dataUrl: IMAGE,
    caption: 'Kitchen',
    category: 'Kitchen',
  });
  assert.equal(sent.statusCode, 200, sent.body);

  const issue = await worker('POST', `/api/tasks/${taskId}/issues`, {
    body: 'Broken tap under the sink',
  });
  assert.equal(issue.statusCode, 200, issue.body);

  const detail = (await (await worker('GET', `/api/my-jobs/${taskId}`)).json()) as Detail;
  assert.equal(detail.job.photoDone, 1);
  assert.equal(detail.job.requiredPhotos[0]?.done, true);
  assert.equal(detail.proof.photos[0]?.category, 'Kitchen');
  assert.deepEqual(
    detail.proof.issues.map((entry) => entry.body),
    ['Broken tap under the sink']
  );
  assert.ok(detail.proof.events.some((event) => event.action === 'issue_reported'));
});

test('completion is refused until every required photo slot is filled', async () => {
  await worker('POST', `/api/tasks/${taskId}/start`);
  for (const check of [1, 2, 3, 4, 5]) {
    const ticked = await worker('POST', `/api/tasks/${taskId}/checklist`, {
      position: check,
      done: true,
    });
    assert.equal(ticked.statusCode, 200, ticked.body);
  }

  const blocked = await worker('POST', `/api/tasks/${taskId}/complete`);
  assert.equal(blocked.statusCode, 409, blocked.body);
  assert.match((blocked.json() as { message: string }).message, /proof photos first/i);

  for (const category of REQUIRED_PHOTO_CATEGORIES.slice(1)) {
    const sent = await worker('POST', `/api/tasks/${taskId}/photos`, {
      dataUrl: IMAGE,
      category,
    });
    assert.equal(sent.statusCode, 200, sent.body);
  }

  const done = await worker('POST', `/api/tasks/${taskId}/complete`);
  assert.equal(done.statusCode, 200, done.body);
  const detail = (await (await worker('GET', `/api/my-jobs/${taskId}`)).json()) as Detail;
  assert.equal(detail.job.status, 'done');
  assert.ok(detail.job.completedAt);
});
