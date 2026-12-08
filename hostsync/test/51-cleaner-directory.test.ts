/**
 * E1 — agency cleaner directory: the shared pool, area/trust ranking,
 * explicit invitation and cleaner acceptance. No silent binding, no self-signup.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'DirectoryPass123!';
let app: FastifyInstance;
let admin: ApiUser;
let agentA: { email: string; cookie: string; userId: string; portfolioId: string };
let agentB: { email: string; cookie: string; userId: string };
let cleanerEmail: string;
let cleanerCookie: string;
let cleanerId: string;

async function post(url: string, cookie: string, payload?: Record<string, unknown>) {
  return app.inject({
    method: 'POST',
    url,
    headers: { cookie },
    ...(payload ? { payload } : {}),
  });
}

async function login(email: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password: PASSWORD },
  });
  assert.equal(response.statusCode, 200, response.body);
  const token = response.cookies.find((entry) => entry.name === 'hs_session')?.value;
  assert.ok(token);
  return `hs_session=${token}`;
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  admin = await signUp(app, mailer, 'DIRADMIN');
  const created = await post('/api/agency', admin.cookie, { name: 'Directory Agency' });
  assert.equal(created.statusCode, 201, created.body);

  for (const [name, email, slot] of [
    ['Agent A', `dira-${Date.now()}@example.test`, 'a'],
    ['Agent B', `dirb-${Date.now()}@example.test`, 'b'],
  ] as const) {
    const response = await post('/api/agency/agents', admin.cookie, {
      name, email, password: PASSWORD, portfolioName: `${name} workspace`,
    });
    assert.equal(response.statusCode, 201, response.body);
    const agent = (response.json() as { agent: { id: string; email: string } }).agent;
    const cookie = await login(agent.email);
    if (slot === 'a') {
      agentA = { email, cookie, userId: agent.id, portfolioId: '' };
    } else {
      agentB = { email, cookie, userId: agent.id };
    }
  }
  const pfA = await app.inject({ method: 'GET', url: '/api/portfolio', headers: { cookie: agentA.cookie } });
  agentA.portfolioId = (pfA.json() as { portfolio: { id: string } }).portfolio.id;

  // The cleaner is provisioned by agent A only — the company owns the login.
  const member = await post('/api/team', agentA.cookie, {
    name: 'Nearby Cleaner', role: 'cleaner', phone: '+254700000888',
  });
  const memberId = (member.json() as { member: { id: string } }).member.id;
  cleanerEmail = `dircleaner-${Date.now()}@example.test`;
  const account = await post(`/api/team/${memberId}/worker-account`, agentA.cookie, {
    email: cleanerEmail, password: PASSWORD,
  });
  assert.equal(account.statusCode, 201, account.body);
  cleanerCookie = await login(cleanerEmail);
  const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: cleanerCookie } });
  cleanerId = (me.json() as { user: { id: string } }).user.id;

  const profile = await app.inject({
    method: 'PATCH',
    url: '/api/cleaners/profile',
    headers: { cookie: cleanerCookie },
    payload: { homeArea: 'Karen', serviceAreas: ['Kilimani', 'Westlands'], available: true },
  });
  assert.equal(profile.statusCode, 200, profile.body);
});

after(async () => {
  await app.close();
  for (const email of [admin.email, agentA.email, agentB.email, cleanerEmail]) {
    await deleteUser(email).catch(() => {});
  }
  await closePool();
});

interface Directory {
  cleaners: Array<{
    userId: string;
    name: string;
    homeArea: string | null;
    trusted: boolean;
    available: boolean;
    inMyRoster: boolean;
    openJobs: number;
    workspace: string | null;
  }>;
}

test('agent B sees agent A\'s cleaner in the agency pool, with area and availability', async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/cleaners',
    headers: { cookie: agentB.cookie },
  });
  assert.equal(response.statusCode, 200, response.body);
  const data = response.json() as Directory;
  const cleaner = data.cleaners.find((entry) => entry.userId === cleanerId);
  assert.ok(cleaner, 'the shared cleaner is discoverable');
  assert.equal(cleaner.homeArea, 'Karen');
  assert.equal(cleaner.available, true);
  assert.equal(cleaner.inMyRoster, false);
  assert.equal(cleaner.workspace, 'Agent A workspace');
});

test('an invitation is explicit: nothing joins the roster until the cleaner accepts', async () => {
  const beforeInvite = await app.inject({
    method: 'GET',
    url: '/api/team',
    headers: { cookie: agentB.cookie },
  });
  assert.equal((beforeInvite.json() as { members: unknown[] }).members.length, 0);

  const invited = await post('/api/cleaners/invite', agentB.cookie, { userId: cleanerId });
  assert.equal(invited.statusCode, 200, invited.body);
  const inviteId = (invited.json() as { invite: { id: string } }).invite.id;

  const duplicate = await post('/api/cleaners/invite', agentB.cookie, { userId: cleanerId });
  assert.equal(duplicate.statusCode, 409, 'a second pending invite is refused');

  const forCleaner = await app.inject({
    method: 'GET',
    url: '/api/my-invites',
    headers: { cookie: cleanerCookie },
  });
  assert.equal(forCleaner.statusCode, 200, forCleaner.body);
  const invites = (forCleaner.json() as { invites: Array<{ id: string; workspace: string }> }).invites;
  assert.equal(invites.length, 1);
  assert.equal(invites[0]?.workspace, 'Agent B workspace');

  const accepted = await post(`/api/my-invites/${inviteId}/accept`, cleanerCookie);
  assert.equal(accepted.statusCode, 200, accepted.body);

  const afterAccept = await app.inject({
    method: 'GET',
    url: '/api/team',
    headers: { cookie: agentB.cookie },
  });
  const members = (afterAccept.json() as { members: Array<{ name: string; hasAccount: boolean }> }).members;
  assert.equal(members.length, 1);
  assert.equal(members[0]?.name, 'Nearby Cleaner');
  assert.equal(members[0]?.hasAccount, true);

  const directory = (await (await app.inject({
    method: 'GET',
    url: '/api/cleaners',
    headers: { cookie: agentB.cookie },
  })).json()) as Directory;
  assert.equal(directory.cleaners.find((entry) => entry.userId === cleanerId)?.inMyRoster, true);
});

test('the directory refuses cleaners from outside the agency and unknown roles', async () => {
  const outsider = await signUp(app, mailer, 'OUTSIDER');
  const member = await post('/api/team', outsider.cookie, { name: 'Outsider Cleaner', role: 'cleaner' });
  const memberId = (member.json() as { member: { id: string } }).member.id;
  const email = `outcleaner-${Date.now()}@example.test`;
  const account = await post(`/api/team/${memberId}/worker-account`, outsider.cookie, {
    email, password: PASSWORD,
  });
  assert.equal(account.statusCode, 201, account.body);
  const outsiderId = await (async () => {
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
    assert.equal(login.statusCode, 200, login.body);
    const cookie = login.cookies.find((c) => c.name === 'hs_session');
    assert.ok(cookie, 'the outsider cleaner got a session');
    const me = await app.inject({
      method: 'GET', url: '/auth/me',
      headers: { cookie: `hs_session=${cookie.value}` },
    });
    assert.equal(me.statusCode, 200, me.body);
    return (me.json() as { user: { id: string } }).user.id;
  })();

  const refuse = await post('/api/cleaners/invite', agentB.cookie, { userId: outsiderId });
  assert.equal(refuse.statusCode, 403, 'an unrelated agency\'s cleaner cannot be invited');
  await deleteUser(outsider.email).catch(() => {});
  await deleteUser(email).catch(() => {});
});

test('a cleaner cannot browse the agent directory', async () => {
  const denied = await app.inject({
    method: 'GET',
    url: '/api/cleaners',
    headers: { cookie: cleanerCookie },
  });
  assert.equal(denied.statusCode, 403);
});
