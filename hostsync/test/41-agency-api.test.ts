/**
 * Part 1 — an agency sits above agents' own workspaces. The admin creates
 * accounts, sees a roll-up, and can pause an agent; isolation is unchanged.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool, query } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'AgentAccess123!';
let app: FastifyInstance;
let admin: ApiUser;
let agencyId: string;
let agentA: ApiUser;
let agentB: ApiUser;
let agentAId: string;
let agentBId: string;
let agentACookie: string;
let agentBCookie: string;

interface Overview {
  agency: { id: string; name: string; isAdmin?: boolean };
  totals: {
    agents: number;
    properties: number;
    staysToday: number;
    openTasks: number;
    draftStatements: number;
    monthRevenueCents: number;
  };
  agents: Array<{ id: string; name: string; email: string; portfolioId: string; properties: number }>;
  properties: Array<{ id: string; name: string; portfolioId: string; agentName: string }>;
}

function post(url: string, cookie: string, payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url, headers: { cookie }, payload });
}

async function loginAgent(email: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password: PASSWORD },
  });
  assert.equal(response.statusCode, 200, response.body);
  const token = response.cookies.find((entry) => entry.name === 'hs_session')?.value;
  assert.ok(token, 'agent got a session');
  return `hs_session=${token}`;
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  admin = await signUp(app, mailer, 'SmartEdge Agency');

  const created = await post('/api/agency', admin.cookie, { name: 'SmartEdge Property Group' });
  assert.equal(created.statusCode, 201, created.body);
  agencyId = (created.json() as { agency: { id: string } }).agency.id;

  for (const [name, email, label] of [
    ['Brian Omondi', `brian-${Date.now()}@example.test`, 'A'],
    ['Grace Wanjiku', `grace-${Date.now()}@example.test`, 'B'],
  ] as const) {
    const response = await post('/api/agency/agents', admin.cookie, {
      name,
      email,
      password: PASSWORD,
      portfolioName: `${name} workspace`,
    });
    assert.equal(response.statusCode, 201, response.body);
    const { agent } = response.json() as { agent: { id: string; email: string } };
    if (label === 'A') {
      agentAId = agent.id;
      agentA = { email: agent.email, cookie: '', userId: agent.id, portfolioId: '' };
      agentACookie = await loginAgent(agent.email);
      agentA.cookie = agentACookie;
    } else {
      agentBId = agent.id;
      agentB = { email: agent.email, cookie: '', userId: agent.id, portfolioId: '' };
      agentBCookie = await loginAgent(agent.email);
      agentB.cookie = agentBCookie;
    }
  }
});

after(async () => {
  await app.close();
  await deleteUser(agentA.email).catch(() => {});
  await deleteUser(agentB.email).catch(() => {});
  await deleteUser(admin.email).catch(() => {});
  await closePool();
});

test('the admin sees the agency and its agents in one roll-up', async () => {
  const response = await app.inject({
    method: 'GET',
    url: '/api/agency',
    headers: { cookie: admin.cookie },
  });
  assert.equal(response.statusCode, 200, response.body);
  const body = response.json() as Overview;
  assert.equal(body.agency.id, agencyId);
  assert.equal(body.agency.name, 'SmartEdge Property Group');
  assert.equal(body.totals.agents, 2);
  assert.equal(body.agents.length, 2);
  assert.deepEqual(
    body.agents.map((agent) => agent.email).sort(),
    [agentA.email, agentB.email].sort()
  );
});

test('each agent has an empty workspace of their own, and the header knows who is admin', async () => {
  const mine = await app.inject({
    method: 'GET',
    url: '/api/portfolio',
    headers: { cookie: agentACookie },
  });
  assert.equal(mine.statusCode, 200, mine.body);
  const mineBody = mine.json() as { properties: number; agency: { name: string; isAdmin: boolean } };
  assert.equal(mineBody.properties, 0);
  assert.equal(mineBody.agency.name, 'SmartEdge Property Group');
  assert.equal(mineBody.agency.isAdmin, false);

  const adminHeader = await app.inject({
    method: 'GET',
    url: '/api/portfolio',
    headers: { cookie: admin.cookie },
  });
  assert.equal(adminHeader.statusCode, 200, adminHeader.body);
  const adminBody = adminHeader.json() as { agency: { isAdmin: boolean } | null };
  assert.equal(adminBody.agency?.isAdmin, true);
});

test('an agent cannot administer the agency or read another agent’s property', async () => {
  const refused = await app.inject({
    method: 'GET',
    url: '/api/agency',
    headers: { cookie: agentACookie },
  });
  assert.equal(refused.statusCode, 403, refused.body);

  const property = await createProperty(app, agentB, { name: 'Grace Only House' });
  const foreign = await app.inject({
    method: 'GET',
    url: `/api/properties/${property.id}`,
    headers: { cookie: agentACookie },
  });
  assert.equal(foreign.statusCode, 404, 'existence must not leak across agents');
});

test('the roll-up counts properties from both workspaces', async () => {
  await createProperty(app, agentA, { name: 'Brian House One' });
  await createProperty(app, agentA, { name: 'Brian House Two' });
  const response = await app.inject({
    method: 'GET',
    url: '/api/agency',
    headers: { cookie: admin.cookie },
  });
  const body = response.json() as Overview;
  assert.equal(body.totals.properties, 3);
  const a = body.agents.find((agent) => agent.id === agentAId);
  const b = body.agents.find((agent) => agent.id === agentBId);
  assert.equal(a?.properties, 2);
  assert.equal(b?.properties, 1);
});

test('an agent cannot create another agency, and a duplicate email is refused', async () => {
  const already = await post('/api/agency', agentACookie, { name: 'A rogue agency' });
  assert.equal(already.statusCode, 409, already.body);

  const duplicate = await post('/api/agency/agents', admin.cookie, {
    name: 'Duplicate',
    email: agentA.email.toUpperCase(),
    password: PASSWORD,
  });
  assert.equal(duplicate.statusCode, 409, duplicate.body);
});

test('pausing an agent ends their session; resuming lets them sign in again', async () => {
  const paused = await post(`/api/agency/agents/${agentAId}/pause`, admin.cookie, {});
  assert.equal(paused.statusCode, 200, paused.body);
  assert.equal((paused.json() as { agent: { disabled: boolean } }).agent.disabled, true);

  const dead = await app.inject({
    method: 'GET',
    url: '/api/portfolio',
    headers: { cookie: agentACookie },
  });
  assert.equal(dead.statusCode, 401, 'the paused agent has no live session');

  const blocked = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: agentA.email, password: PASSWORD },
  });
  assert.equal(blocked.statusCode, 403, 'and cannot sign in again');

  const resumed = await post(`/api/agency/agents/${agentAId}/resume`, admin.cookie, {});
  assert.equal(resumed.statusCode, 200, resumed.body);
  assert.equal((resumed.json() as { agent: { disabled: boolean } }).agent.disabled, false);

  const back = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: agentA.email, password: PASSWORD },
  });
  assert.equal(back.statusCode, 200, back.body);
  agentACookie = `hs_session=${back.cookies.find((entry) => entry.name === 'hs_session')?.value}`;
  agentA.cookie = agentACookie;
});

test('the admin sees every property and can move one to another agent', async () => {
  const before = (
    await app.inject({ method: 'GET', url: '/api/agency', headers: { cookie: admin.cookie } })
  ).json() as Overview;
  const property = before.properties.find((entry) => entry.agentName === 'Brian Omondi');
  assert.ok(property, 'Brian has a property in the roll-up');
  const target = before.agents.find((entry) => entry.id === agentBId)!;

  const moved = await post(`/api/agency/properties/${property!.id}/transfer`, admin.cookie, {
    toAgentId: target.id,
  });
  assert.equal(moved.statusCode, 200, moved.body);

  const after = (
    await app.inject({ method: 'GET', url: '/api/agency', headers: { cookie: admin.cookie } })
  ).json() as Overview;
  const relocated = after.properties.find((entry) => entry.id === property!.id)!;
  assert.equal(relocated.agentName, 'Grace Wanjiku');
  assert.equal(relocated.portfolioId, target.portfolioId);

  const oldAgent = await app.inject({
    method: 'GET',
    url: `/api/properties/${property!.id}`,
    headers: { cookie: agentACookie },
  });
  assert.equal(oldAgent.statusCode, 404, 'the old agent loses access');
  const newAgent = await app.inject({
    method: 'GET',
    url: `/api/properties/${property!.id}`,
    headers: { cookie: agentBCookie },
  });
  assert.equal(newAgent.statusCode, 200, 'the new agent gains it');
});

test('a settled statement needs confirmation and leaves its money history untouched', async () => {
  const overview = (
    await app.inject({ method: 'GET', url: '/api/agency', headers: { cookie: admin.cookie } })
  ).json() as Overview;
  const property = overview.properties[0]!;
  const targetId = property.portfolioId === overview.agents.find((entry) => entry.id === agentAId)?.portfolioId
    ? agentBId
    : agentAId;
  const targetName = targetId === agentAId ? 'Brian Omondi' : 'Grace Wanjiku';
  const grace = overview.agents.find((entry) => entry.id === agentBId)!;

  const refused = await post(`/api/agency/properties/${property.id}/transfer`, admin.cookie, {
    toAgentId: admin.userId,
  });
  assert.equal(refused.statusCode, 404, 'the admin is not a transfer target');

  await query(
    `insert into statement (portfolio_id, property_id, owner_name, period_start, period_end, status)
     values ($1, $2, 'Settled owner', date '2026-01-01', date '2026-01-31', 'approved')`,
    [grace.portfolioId, property.id]
  );

  const before = await query<{ portfolio_id: string; gross_cents: number }>(
    'select portfolio_id, gross_cents from statement where property_id = $1 and status = $2',
    [property.id, 'approved']
  );
  assert.equal(before.length, 1, 'the frozen statement exists');

  const blocked = await post(`/api/agency/properties/${property.id}/transfer`, admin.cookie, {
    toAgentId: targetId,
  });
  assert.equal(blocked.statusCode, 409, blocked.body);
  assert.match(blocked.json().message, /confirm/i);

  const moved = await post(`/api/agency/properties/${property.id}/transfer`, admin.cookie, {
    toAgentId: targetId,
    confirm: true,
  });
  assert.equal(moved.statusCode, 200, moved.body);
  assert.equal((moved.json() as { historyRetained: boolean }).historyRetained, true);

  const after = await query<{ portfolio_id: string; gross_cents: number }>(
    'select portfolio_id, gross_cents from statement where property_id = $1 and status = $2',
    [property.id, 'approved']
  );
  assert.equal(after[0]?.portfolio_id, before[0]?.portfolio_id, 'the settled statement did not move');
  assert.equal(after[0]?.gross_cents, before[0]?.gross_cents, 'its numbers did not change');

  const listing = await (
    await app.inject({ method: 'GET', url: '/api/agency', headers: { cookie: admin.cookie } })
  ).json() as Overview;
  assert.equal(listing.properties.find((entry) => entry.id === property.id)?.agentName, targetName);
});
