/**
 * F1 — trust hardening: linking is consent-based, a shared cleaner cannot
 * have their password reset by one agent, and pause counts cleaner rosters only.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'TrustPass123!';
let app: FastifyInstance;
let ownerA: ApiUser;
let ownerB: ApiUser;
let workerEmail: string;
let workerCookie: string;
let memberAId: string;
let memberBId: string;

async function post(url: string, cookie: string, payload?: Record<string, unknown>) {
  return app.inject({ method: 'POST', url, headers: { cookie }, ...(payload ? { payload } : {}) });
}
async function login(email: string) {
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(r.statusCode, 200, r.body);
  return `hs_session=${r.cookies.find((c) => c.name === 'hs_session')!.value}`;
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  ownerA = await signUp(app, mailer, 'TRUSTA');
  ownerB = await signUp(app, mailer, 'TRUSTB');
  await createProperty(app, ownerA, { name: 'Trust House A' });
  const memberA = await post('/api/team', ownerA.cookie, { name: 'Shared Worker', role: 'cleaner' });
  memberAId = (memberA.json() as { member: { id: string } }).member.id;
  workerEmail = `trust-worker-${Date.now()}@example.test`;
  await post(`/api/team/${memberAId}/worker-account`, ownerA.cookie, { email: workerEmail, password: PASSWORD });
  workerCookie = await login(workerEmail);
  // A manager roster row on the same login must not keep the cleaner login alive.
  await post('/api/team', ownerB.cookie, { name: 'Shared Worker', role: 'manager' });
  // The second cleaner roster is added through a consented invite.
  const memberB = await post('/api/team', ownerB.cookie, { name: 'Shared Worker', role: 'cleaner' });
  memberBId = (memberB.json() as { member: { id: string } }).member.id;
});

after(async () => {
  await app.close();
  for (const email of [ownerA.email, ownerB.email, workerEmail]) await deleteUser(email).catch(() => {});
  await closePool();
});

test('worker-link sends an invite; the cleaner must accept before joining', async () => {
  const beforeRoster = await app.inject({ method: 'GET', url: '/api/team', headers: { cookie: ownerB.cookie } });
  const beforeMembers = (beforeRoster.json() as { members: Array<{ hasAccount: boolean }> }).members;
  const linkedMember = beforeMembers.find((m) => !m.hasAccount);
  assert.ok(linkedMember);

  const real = await post(`/api/team/${memberBId}/worker-link`, ownerB.cookie, { email: workerEmail });
  assert.equal(real.statusCode, 200, real.body);
  const roster = await app.inject({ method: 'GET', url: '/api/team', headers: { cookie: ownerB.cookie } });
  assert.equal((roster.json() as { members: Array<{ hasAccount: boolean }> }).members.filter((m) => m.hasAccount).length, 0,
    'no silent bind');

  const invites = await app.inject({ method: 'GET', url: '/api/my-invites', headers: { cookie: workerCookie } });
  assert.equal((invites.json() as { invites: unknown[] }).invites.length, 1);
});

test('one agent cannot reset a shared cleaner password', async () => {
  // Accept the invite first so the cleaner has two active cleaner rosters.
  const invites = await app.inject({ method: 'GET', url: '/api/my-invites', headers: { cookie: workerCookie } });
  const id = (invites.json() as { invites: Array<{ id: string }> }).invites[0]!.id;
  await post(`/api/my-invites/${id}/accept`, workerCookie);

  const reset = await post(`/api/team/${memberAId}/worker-password`, ownerA.cookie, { password: 'AnotherPass123!' });
  assert.equal(reset.statusCode, 409, reset.body);
  assert.match((reset.json() as { message: string }).message, /reset their own password/);
});

test('pause at one roster keeps the login alive while another cleaner roster is active', async () => {
  const paused = await post(`/api/team/${memberBId}/pause`, ownerB.cookie);
  assert.equal(paused.statusCode, 200, paused.body);
  const loginStill = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: workerEmail, password: PASSWORD } });
  assert.equal(loginStill.statusCode, 200, 'a still-active cleaner roster keeps the login');
});
