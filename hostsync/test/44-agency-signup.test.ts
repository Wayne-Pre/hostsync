/** P0-2: an agency admin can be created by signup, not only by the seeder. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { deleteUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const EMAIL = `agency-signup-${Date.now()}@example.test`;
const AGENT_EMAIL = `agency-new-agent-${Date.now()}@example.test`;
const PASSWORD = 'AgencySignup123!';
let app: FastifyInstance;
let cookie: string;

before(async () => {
  app = buildApp({ mailer });
  await app.ready();

  const registered = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email: EMAIL, password: PASSWORD, displayName: 'Agency Owner' },
  });
  assert.equal(registered.statusCode, 201, registered.body);

  const message = mailer.outbox.filter((entry) => entry.to === EMAIL).at(-1);
  const code = /\b(\d{6})\b/.exec(message?.text ?? '')?.[1];
  assert.ok(code, 'a verification code was mailed');

  const verified = await app.inject({
    method: 'POST',
    url: '/auth/verify',
    payload: { email: EMAIL, code },
  });
  assert.equal(verified.statusCode, 200, verified.body);
  const token = verified.cookies.find((entry) => entry.name === 'hs_session')?.value;
  assert.ok(token, 'a real session was issued');
  cookie = `hs_session=${token}`;
});

after(async () => {
  await deleteUser(AGENT_EMAIL).catch(() => {});
  await deleteUser(EMAIL).catch(() => {});
  await app.close();
  await closePool();
});

test('signup can create an agency admin with no personal portfolio', async () => {
  const onboarded = await app.inject({
    method: 'POST',
    url: '/onboarding',
    headers: { cookie },
    payload: { agencyName: 'Fresh Start Agency', displayName: 'Ada Owner' },
  });
  assert.equal(onboarded.statusCode, 200, onboarded.body);
  const body = onboarded.json() as {
    agency: { id: string; name: string } | null;
    portfolio: { id: string } | null;
  };
  assert.equal(body.agency?.name, 'Fresh Start Agency');
  assert.equal(body.portfolio, null, 'no personal workspace was invented');

  const overview = await app.inject({
    method: 'GET',
    url: '/api/agency',
    headers: { cookie },
  });
  assert.equal(overview.statusCode, 200, overview.body);
  const data = overview.json() as { agency: { name: string }; totals: { agents: number } };
  assert.equal(data.agency.name, 'Fresh Start Agency');
  assert.equal(data.totals.agents, 0);

  const noPortfolio = await app.inject({
    method: 'GET',
    url: '/api/portfolio',
    headers: { cookie },
  });
  assert.equal(noPortfolio.statusCode, 409, 'the shell must tolerate this for admins');

  const agent = await app.inject({
    method: 'POST',
    url: '/api/agency/agents',
    headers: { cookie },
    payload: {
      name: 'New Agent',
      email: AGENT_EMAIL,
      password: PASSWORD,
    },
  });
  assert.equal(agent.statusCode, 201, agent.body);

  const after = await app.inject({
    method: 'GET',
    url: '/api/agency',
    headers: { cookie },
  });
  const updated = after.json() as { totals: { agents: number; properties: number } };
  assert.equal(updated.totals.agents, 1);
  assert.equal(updated.totals.properties, 0);
});
