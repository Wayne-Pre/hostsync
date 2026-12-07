/**
 * D3 — the visual dispatch board: a timeline view with property rows,
 * colour-coded status blocks, an assign panel and a job detail sidebar.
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
let taskId: string;

before(async () => {
  ui = await startUi();
  owner = await newUser(ui.app, 'TIMEUI');
  const property = await createProperty(ui.app, owner, { name: 'Timeline Loft' });
  const member = await ui.app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Amina Yusuf', role: 'cleaner' },
  });
  assert.equal(member.statusCode, 201, member.body);
  const created = await ui.app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Morning turnover',
      date: todayUTC(),
      windowStart: '09:00',
      windowEnd: '13:00',
      assignee: 'Amina Yusuf',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  taskId = (created.json() as { task: { id: string } }).task.id;
});

after(async () => {
  if (context) await context.close();
  await deleteUser(owner.email).catch(() => {});
  await ui.close();
  await closePool();
});

test('the timeline shows a property row, a status block, cleaner load and detail', async () => {
  context = await ui.context();
  await context.addCookies([{ name: 'hs_session', value: owner.cookie.split('=')[1]!, url: ui.baseUrl }]);
  const page = await context.newPage();
  await page.goto('/operations');
  await page.locator('[data-testid="board"]').waitFor();

  await page.locator('[data-testid="view-timeline"]').click();
  const timeline = page.locator('[data-testid="timeline-board"]');
  await timeline.waitFor();
  assert.equal(await page.locator('[data-testid="board"]').isVisible(), false);

  const row = timeline.locator(`[data-property]`).filter({ hasText: 'Timeline Loft' });
  assert.equal(await row.count(), 1, 'one row per property');
  const block = timeline.locator(`[data-task="${taskId}"]`);
  await block.waitFor();
  assert.equal(await block.getAttribute('data-status'), 'assigned');

  const panel = page.locator('[data-testid="assign-panel"]');
  await panel.waitFor();
  assert.match(await panel.innerText(), /Amina Yusuf/);
  assert.match(await panel.innerText(), /1 open job/);

  await block.click();
  const detail = page.locator('[data-testid="timeline-detail"]');
  await detail.waitFor();
  assert.match(await detail.innerText(), /Timeline Loft/);
  assert.match(await detail.innerText(), /Checkout/);
  assert.match(await detail.innerText(), /Next check-in/);
  assert.match(await detail.innerText(), /Window/);
});
