/**
 * E-level field-worker flow on a phone: next job → start → room checklist →
 * six proof slots → issue → review → complete → success, with attribution.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { REQUIRED_PHOTO_CATEGORIES } from '../src/operations.ts';
import { closePool } from '../src/db.ts';
import { addDays, todayUTC } from '../src/dates.ts';
import { createProperty, deleteUser } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { newUser, startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

const PASSWORD = 'FieldUIPass123!';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7ZkAAAAASUVORK5CYII=',
  'base64'
);

let ui: UiHarness;
let owner: ApiUser;
let workerEmail: string;
let workerCookie: { name: string; value: string };
let context: BrowserContext;
let taskId: string;

before(async () => {
  ui = await startUi();
  owner = await newUser(ui.app, 'FIELD');
  const property = await createProperty(ui.app, owner, { name: 'Field House' });

  const member = await ui.app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Otieno Kefa', role: 'cleaner' },
  });
  assert.equal(member.statusCode, 201, member.body);
  const memberId = (member.json() as { member: { id: string } }).member.id;

  workerEmail = `ui-worker-${Date.now()}@example.test`;
  const account = await ui.app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/worker-account`,
    headers: { cookie: owner.cookie },
    payload: { email: workerEmail, password: PASSWORD },
  });
  assert.equal(account.statusCode, 201, account.body);

  const login = await ui.app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: workerEmail, password: PASSWORD },
  });
  assert.equal(login.statusCode, 200, login.body);
  const cookie = login.cookies.find((entry) => entry.name === 'hs_session');
  assert.ok(cookie);
  workerCookie = { name: cookie.name, value: cookie.value };

  const created = await ui.app.inject({
    method: 'POST',
    url: '/api/tasks',
    headers: { cookie: owner.cookie },
    payload: {
      propertyId: property.id,
      kind: 'turnover',
      title: 'Clean after checkout',
      date: addDays(todayUTC(), 1),
      windowStart: '11:00',
      windowEnd: '15:00',
      assignee: 'Otieno Kefa',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  taskId = (created.json() as { task: { id: string } }).task.id;
});

after(async () => {
  if (context) await context.close();
  await deleteUser(owner.email).catch(() => {});
  await deleteUser(workerEmail).catch(() => {});
  await ui.close();
  await closePool();
});

test('a cleaner works one job end to end on a phone-sized screen', async () => {
  context = await ui.context();
  await context.addCookies([{ ...workerCookie, url: ui.baseUrl }]);
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto('/my-jobs');

  await page.getByRole('heading', { name: /Today's work/i }).waitFor();
  assert.equal(await page.locator('.worker-who strong').innerText(), 'Otieno Kefa');
  const next = page.locator('[data-testid="worker-next"]');
  await next.getByRole('heading', { name: 'Field House' }).waitFor();
  assert.match(await next.innerText(), /TIGHT TURNOVER/, 'a four-hour window is flagged');

  const widths = await page.evaluate(() => {
    const g = globalThis as any;
    return { viewport: g.innerWidth as number, scroll: g.document.documentElement.scrollWidth as number };
  });
  assert.ok(widths.scroll <= widths.viewport + 1, 'no horizontal overflow on a phone');

  await page.locator('[data-testid="worker-start"]').click();
  await page.waitForURL(new RegExp(`/my-jobs/${taskId}$`));
  await page.locator('[data-testid="worker-open-checklist"]').waitFor();

  await page.locator('[data-testid="worker-open-checklist"]').click();
  await page.waitForURL(new RegExp(`/my-jobs/${taskId}/checklist$`));
  await page.locator('[data-testid="checklist-progress"]').filter({ hasText: '0 of 5' }).waitFor();
  for (let position = 1; position <= 5; position += 1) {
    await page.locator(`[data-testid="check-${position}"]`).check();
    await page.locator('[data-testid="checklist-progress"]')
      .filter({ hasText: `${position} of 5` }).waitFor();
  }

  await page.locator('[data-testid="worker-to-photos"]').click();
  await page.waitForURL(new RegExp(`/my-jobs/${taskId}/photos$`));
  await page.locator('[data-testid="photo-progress"]').filter({ hasText: '0 of 6' }).waitFor();
  assert.equal(await page.locator('[data-testid="photo-slots"] li').count(), 6);

  for (const [index, category] of REQUIRED_PHOTO_CATEGORIES.entries()) {
    const slug = category.replace(/\s/g, '-');
    await page.locator(`[data-testid="photo-input-${slug}"]`).setInputFiles({
      name: `proof-${index}.png`,
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.locator('[data-testid="photo-progress"]')
      .filter({ hasText: `${index + 1} of 6` }).waitFor();
  }

  await page.locator('[data-testid="issue-text"]').fill('A tap was leaking under the sink');
  await page.locator('[data-testid="report-issue"]').click();
  await page.locator('.worker-issue').filter({ hasText: 'leaking' }).waitFor();

  await page.locator('[data-testid="worker-to-review"]').click();
  await page.waitForURL(new RegExp(`/my-jobs/${taskId}/review$`));
  await page.locator('[data-testid="review-checks"]').filter({ hasText: '5/5' }).waitFor();
  await page.locator('[data-testid="review-photos"]').filter({ hasText: '6/6' }).waitFor();

  const complete = page.locator('[data-testid="worker-complete"]');
  assert.equal(await complete.isDisabled(), true, 'the confirmation guard holds');
  await page.locator('[data-testid="review-confirm"]').check();
  assert.equal(await complete.isEnabled(), true);
  await complete.click();
  await page.locator('[data-testid="worker-success"]').waitFor();

  const proof = await ui.app.inject({
    method: 'GET',
    url: `/api/tasks/${taskId}/proof`,
    headers: { cookie: `hs_session=${workerCookie.value}` },
  });
  assert.equal(proof.statusCode, 200, proof.body);
  const trail = proof.json() as { photos: unknown[]; events: Array<{ action: string }> };
  assert.equal(trail.photos.length, 6);
  assert.ok(trail.events.some((event) => event.action === 'issue_reported'));
  assert.ok(trail.events.some((event) => event.action === 'complete'));
});
