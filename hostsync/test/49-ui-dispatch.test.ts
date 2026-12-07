/**
 * D2 — the dispatcher's today section on the dashboard: four honest KPIs,
 * a table with checkout/check-in times and a tight badge.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { closePool } from '../src/db.ts';
import { todayUTC } from '../src/dates.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { newUser, startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

let ui: UiHarness;
let owner: ApiUser;
let context: BrowserContext;

before(async () => {
  ui = await startUi();
  owner = await newUser(ui.app, 'DISPUI');
  const property = await createProperty(ui.app, owner, { name: 'Timeline House' });
  await ui.app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Faith Muthoni', role: 'cleaner' },
  });
  for (const task of [
    { title: 'Quick turnover', start: '11:00', end: '14:00' },
    { title: 'All-day turnover', start: '09:00', end: '18:00' },
  ]) {
    const created = await ui.app.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { cookie: owner.cookie },
      payload: {
        propertyId: property.id,
        kind: 'turnover',
        title: task.title,
        date: todayUTC(),
        windowStart: task.start,
        windowEnd: task.end,
        assignee: 'Faith Muthoni',
      },
    });
    assert.equal(created.statusCode, 201, created.body);
  }
});

after(async () => {
  if (context) await context.close();
  await deleteUser(owner.email).catch(() => {});
  await ui.close();
  await closePool();
});

test('the dashboard shows today’s dispatch KPIs and table', async () => {
  context = await ui.context();
  await context.addCookies([{ name: 'hs_session', value: owner.cookie.split('=')[1]!, url: ui.baseUrl }]);
  const page = await context.newPage();
  await page.goto('/dashboard');

  const summary = page.locator('[data-testid="dispatch-summary"]');
  await summary.waitFor();
  assert.match(await summary.innerText(), /turnovers today/i);
  assert.match(await summary.innerText(), /tight turnovers/i);
  assert.match(await summary.innerText(), /active cleaners/i);
  assert.match(await summary.innerText(), /average turnaround/i);

  const table = page.locator('[data-testid="dispatch-today-table"]');
  await table.waitFor();
  assert.equal(await table.locator('tbody tr').count(), 2);
  const tight = table.locator('tbody tr').filter({ hasText: 'Quick turnover' });
  assert.match(await tight.innerText(), /TIGHT/);
  assert.match(await tight.innerText(), /Faith Muthoni/);
});
