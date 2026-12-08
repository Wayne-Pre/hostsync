/**
 * E2 — a cleaner sees a work invitation and their workspaces on the phone,
 * and accepts with one tap. The agent's roster updates immediately.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { closePool } from '../src/db.ts';
import { deleteUser } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { newUser, startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

const PASSWORD = 'InviteUIPass123!';
let ui: UiHarness;
let admin: ApiUser;
let agentEmail: string;
let agentCookie: string;
let cleanerEmail: string;
let cleanerCookie: { name: string; value: string };
let cleanerId: string;
let context: BrowserContext;

async function post(url: string, cookie: string, payload?: Record<string, unknown>) {
  return ui.app.inject({
    method: 'POST', url, headers: { cookie }, ...(payload ? { payload } : {}),
  });
}

before(async () => {
  ui = await startUi();
  admin = await newUser(ui.app, 'INVUIADMIN');
  const created = await post('/api/agency', admin.cookie, { name: 'Invite UI Agency' });
  assert.equal(created.statusCode, 201, created.body);

  agentEmail = `invui-agent-${Date.now()}@example.test`;
  const agent = await post('/api/agency/agents', admin.cookie, {
    name: 'Invite Agent', email: agentEmail, password: PASSWORD, portfolioName: 'Invite Agent workspace',
  });
  assert.equal(agent.statusCode, 201, agent.body);
  const login = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: agentEmail, password: PASSWORD } });
  agentCookie = `hs_session=${login.cookies.find((c) => c.name === 'hs_session')!.value}`;

  // A second agent issues the cleaner login (the company owns accounts).
  const secondEmail = `invui-agent2-${Date.now()}@example.test`;
  const second = await post('/api/agency/agents', admin.cookie, {
    name: 'Issuing Agent', email: secondEmail, password: PASSWORD, portfolioName: 'Issuing workspace',
  });
  const secondLogin = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: secondEmail, password: PASSWORD } });
  const secondCookie = `hs_session=${secondLogin.cookies.find((c) => c.name === 'hs_session')!.value}`;
  const member = await post('/api/team', secondCookie, { name: 'UI Cleaner', role: 'cleaner' });
  const memberId = (member.json() as { member: { id: string } }).member.id;
  cleanerEmail = `invui-cleaner-${Date.now()}@example.test`;
  await post(`/api/team/${memberId}/worker-account`, secondCookie, { email: cleanerEmail, password: PASSWORD });
  const cLogin = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: cleanerEmail, password: PASSWORD } });
  cleanerCookie = { name: 'hs_session', value: cLogin.cookies.find((c) => c.name === 'hs_session')!.value };
  const me = await ui.app.inject({ method: 'GET', url: '/auth/me', headers: { cookie: `hs_session=${cleanerCookie.value}` } });
  cleanerId = (me.json() as { user: { id: string } }).user.id;

  const invited = await post('/api/cleaners/invite', agentCookie, { userId: cleanerId });
  assert.equal(invited.statusCode, 200, invited.body);
});

after(async () => {
  if (context) await context.close();
  await deleteUser(admin.email).catch(() => {});
  await deleteUser(agentEmail).catch(() => {});
  await deleteUser(cleanerEmail).catch(() => {});
  await ui.close();
  await closePool();
});

test('a cleaner sees and accepts a work invitation on a phone', async () => {
  context = await ui.context();
  await context.addCookies([{ ...cleanerCookie, url: ui.baseUrl }]);
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto('/my-jobs');

  const invites = page.locator('[data-testid="worker-invites"]');
  await invites.waitFor();
  assert.match(await invites.innerText(), /Invite Agent workspace/);
  assert.equal(await invites.locator('[data-testid="invite-accept"]').count(), 1);

  await invites.locator('[data-testid="invite-accept"]').click();
  await page.locator('[data-testid="worker-workspaces"]').waitFor();
  await invites.waitFor({ state: 'detached' });

  const roster = await ui.app.inject({ method: 'GET', url: '/api/team', headers: { cookie: agentCookie } });
  const members = (roster.json() as { members: Array<{ name: string }> }).members;
  assert.equal(members.length, 1, 'the agent roster now has the cleaner');
  assert.equal(members[0]?.name, 'UI Cleaner');
});

