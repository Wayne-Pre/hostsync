/**
 * E4 — the agency admin can see the shared cleaner pool and provision a
 * cleaner into an agent's team, still through an explicit invitation. Trust
 * is set by the agent in their own workspace.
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
const PASSWORD = 'PoolPass123!';
let app: FastifyInstance;
let admin: ApiUser;
let agentEmail: string;
let agentCookie: string;
let agentId: string;
let cleanerEmail: string;
let cleanerId: string;
let memberId: string;

async function post(url: string, cookie: string, payload?: Record<string, unknown>) {
  return app.inject({ method: 'POST', url, headers: { cookie }, ...(payload ? { payload } : {}) });
}

async function login(email: string): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
  assert.equal(response.statusCode, 200, response.body);
  return `hs_session=${response.cookies.find((c) => c.name === 'hs_session')!.value}`;
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  admin = await signUp(app, mailer, 'POOLADMIN');
  assert.equal((await post('/api/agency', admin.cookie, { name: 'Pool Agency' })).statusCode, 201);

  agentEmail = `pool-agent-${Date.now()}@example.test`;
  const agent = await post('/api/agency/agents', admin.cookie, {
    name: 'Pool Agent', email: agentEmail, password: PASSWORD, portfolioName: 'Pool workspace',
  });
  const created = agent.json() as { agent: { id: string } };
  agentId = created.agent.id;
  agentCookie = await login(agentEmail);

  const issuerEmail = `pool-issuer-${Date.now()}@example.test`;
  await post('/api/agency/agents', admin.cookie, {
    name: 'Pool Issuer', email: issuerEmail, password: PASSWORD, portfolioName: 'Issuer workspace',
  });
  const issuerCookie = await login(issuerEmail);
  const member = await post('/api/team', issuerCookie, { name: 'Pool Cleaner', role: 'cleaner' });
  memberId = (member.json() as { member: { id: string } }).member.id;
  cleanerEmail = `pool-cleaner-${Date.now()}@example.test`;
  await post(`/api/team/${memberId}/worker-account`, issuerCookie, { email: cleanerEmail, password: PASSWORD });
  const cleanerCookie = await login(cleanerEmail);
  const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: cleanerCookie } });
  cleanerId = (me.json() as { user: { id: string } }).user.id;
});

after(async () => {
  await app.close();
  for (const email of [admin.email, agentEmail, cleanerEmail]) await deleteUser(email).catch(() => {});
  await closePool();
});

test('the admin sees the pool and can invite a cleaner into an agent workspace', async () => {
  const pool = await app.inject({ method: 'GET', url: '/api/agency/cleaners', headers: { cookie: admin.cookie } });
  assert.equal(pool.statusCode, 200, pool.body);
  const cleaners = (pool.json() as { cleaners: Array<{ userId: string; name: string }> }).cleaners;
  assert.ok(cleaners.some((entry) => entry.userId === cleanerId));

  const invited = await post('/api/agency/cleaners/invite', admin.cookie, { agentId, userId: cleanerId });
  assert.equal(invited.statusCode, 200, invited.body);
  const inviteId = (invited.json() as { invite: { id: string } }).invite.id;
  const cleanerCookie = await login(cleanerEmail);
  const response = await post(`/api/my-invites/${inviteId}/accept`, cleanerCookie);
  assert.equal(response.statusCode, 200, response.body);

  const roster = await app.inject({ method: 'GET', url: '/api/team', headers: { cookie: agentCookie } });
  assert.equal((roster.json() as { members: Array<{ name: string }> }).members.length, 1);
});

test('an agent can mark their own cleaner trusted; an unrelated roster is refused', async () => {
  const roster = await app.inject({ method: 'GET', url: '/api/team', headers: { cookie: agentCookie } });
  const members = (roster.json() as { members: Array<{ id: string; name: string }> }).members;
  const target = members[0]!;
  const trusted = await post(`/api/team/${target.id}/trust`, agentCookie, { trusted: true });
  assert.equal(trusted.statusCode, 200, trusted.body);

  const foreign = await post(`/api/team/${memberId}/trust`, agentCookie, { trusted: true });
  assert.equal(foreign.statusCode, 404, 'cannot mark another workspace\'s roster trusted');

  const pool = await app.inject({ method: 'GET', url: '/api/agency/cleaners', headers: { cookie: admin.cookie } });
  const entry = (pool.json() as { cleaners: Array<{ userId: string; trusted: boolean }> }).cleaners
    .find((c) => c.userId === cleanerId);
  assert.equal(entry?.trusted, true, 'trust is visible across the agency pool');
});

test('a non-admin cannot list the agency pool', async () => {
  const denied = await app.inject({ method: 'GET', url: '/api/agency/cleaners', headers: { cookie: agentCookie } });
  assert.equal(denied.statusCode, 403);
});
