/**
 * E3 — the dispatcher's "Find a cleaner" panel: shared-pool cleaners with
 * area/trust/load, an area filter, and an invite button for non-roster workers.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { closePool } from '../src/db.ts';
import { deleteUser } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { newUser, startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

const PASSWORD = 'FindUIPass123!';
let ui: UiHarness;
let admin: ApiUser;
let agentEmail: string;
let agentCookie: string;
let cleanerEmail: string;
let cleanerId: string;
let context: BrowserContext;

async function post(url: string, cookie: string, payload?: Record<string, unknown>) {
  return ui.app.inject({ method: 'POST', url, headers: { cookie }, ...(payload ? { payload } : {}) });
}

async function cookieFor(email: string): Promise<string> {
  const login = await ui.app.inject({
    method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD },
  });
  return `hs_session=${login.cookies.find((c) => c.name === 'hs_session')!.value}`;
}

before(async () => {
  ui = await startUi();
  admin = await newUser(ui.app, 'FINDADMIN');
  assert.equal((await post('/api/agency', admin.cookie, { name: 'Find Agency' })).statusCode, 201);

  agentEmail = `find-agent-${Date.now()}@example.test`;
  assert.equal((await post('/api/agency/agents', admin.cookie, {
    name: 'Finding Agent', email: agentEmail, password: PASSWORD, portfolioName: 'Finding workspace',
  })).statusCode, 201);
  const login = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: agentEmail, password: PASSWORD } });
  agentCookie = `hs_session=${login.cookies.find((c) => c.name === 'hs_session')!.value}`;

  const secondEmail = `find-agent2-${Date.now()}@example.test`;
  await post('/api/agency/agents', admin.cookie, {
    name: 'Issuing Agent', email: secondEmail, password: PASSWORD, portfolioName: 'Issuing workspace',
  });
  const secondLogin = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: secondEmail, password: PASSWORD } });
  const secondCookie = `hs_session=${secondLogin.cookies.find((c) => c.name === 'hs_session')!.value}`;
  const member = await post('/api/team', secondCookie, { name: 'Nearby Worker', role: 'cleaner' });
  const memberId = (member.json() as { member: { id: string } }).member.id;
  cleanerEmail = `find-cleaner-${Date.now()}@example.test`;
  await post(`/api/team/${memberId}/worker-account`, secondCookie, { email: cleanerEmail, password: PASSWORD });
  const cLogin = await ui.app.inject({ method: 'POST', url: '/auth/login', payload: { email: cleanerEmail, password: PASSWORD } });
  const me = await ui.app.inject({
    method: 'GET', url: '/auth/me', headers: { cookie: `hs_session=${cLogin.cookies.find((c) => c.name === 'hs_session')!.value}` },
  });
  cleanerId = (me.json() as { user: { id: string } }).user.id;
  await ui.app.inject({
    method: 'PATCH', url: '/api/cleaners/profile',
    headers: { cookie: `hs_session=${cLogin.cookies.find((c) => c.name === 'hs_session')!.value}` },
    payload: { homeArea: 'Karen', serviceAreas: ['Westlands'], available: true },
  });
});

after(async () => {
  if (context) await context.close();
  for (const email of [admin.email, agentEmail, cleanerEmail]) await deleteUser(email).catch(() => {});
  await ui.close();
  await closePool();
});

test('the timeline lists a shared cleaner by area and can invite them', async () => {
  context = await ui.context();
  await context.addCookies([{ name: 'hs_session', value: agentCookie.split('=')[1]!, url: ui.baseUrl }]);
  const page = await context.newPage();
  await page.goto('/operations');
  await page.locator('[data-testid="board"]').waitFor();
  await page.locator('[data-testid="view-timeline"]').click();

  const find = page.locator('[data-testid="find-cleaner"]');
  await find.waitFor();
  const entry = find.locator(`[data-cleaner-id="${cleanerId}"]`);
  await entry.waitFor();
  assert.match(await entry.innerText(), /Nearby Worker/);
  assert.match(await entry.innerText(), /Karen/);
  assert.match(await entry.innerText(), /Issuing workspace/);
  assert.equal(await entry.locator('[data-testid="invite-cleaner"]').count(), 1);

  await find.locator('[data-testid="area-filter"]').fill('Karen');
  await page.waitForTimeout(500);
  assert.equal(await find.locator('[data-cleaner-id]').count(), 1, 'area filter keeps the Karen cleaner');

  await entry.locator('[data-testid="invite-cleaner"]').click();
  // Inviting creates a pending invitation; it does NOT add the roster row.
  // The cleaner must accept, so "On team" correctly does not appear yet.
  const roster = await ui.app.inject({ method: 'GET', url: '/api/team', headers: { cookie: agentCookie } });
  assert.equal((roster.json() as { members: unknown[] }).members.length, 0, 'an invite does not auto-add to the roster');
  const invites = await ui.app.inject({
    method: 'GET', url: '/api/my-invites',
    headers: { cookie: await cookieFor(cleanerEmail) },
  });
  assert.equal((invites.json() as { invites: unknown[] }).invites.length, 1, 'a pending invitation exists');
});
