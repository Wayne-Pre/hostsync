/**
 * A5 — the owner console as a real page in a real browser.
 *
 * The API tests prove the gate; this proves the owner can actually see and
 * operate it: live totals, the three door settings and the approval queue.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { closePool } from '../src/db.ts';
import { promoteEmails, setPolicy } from '../src/admin.ts';
import { deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { startUi, mailer } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

let ui: UiHarness;
let owner: ApiUser;
let page: Page;

before(async () => {
  ui = await startUi();
  owner = await signUp(ui.app, mailer, 'OWNER CONSOLE');
  await promoteEmails([owner.email]);
  page = await ui.signedIn(owner);
});

after(async () => {
  await setPolicy('open', owner.userId).catch(() => {});
  await ui.close();
  await deleteUser(owner.email).catch(() => {});
  await closePool();
});

test('the owner console loads with live totals and three door settings', async () => {
  await page.goto('/admin');
  await page.locator('.admin').waitFor();
  await page.locator('.admin-totals').waitFor();

  assert.match(await page.locator('.admin-head h1').innerText(), /Who is using HostSync/);

  const totals = page.locator('.admin-total');
  assert.ok((await totals.count()) >= 8, 'the console reports the whole system');
  assert.match(await totals.first().innerText(), /accounts created/i);

  const modes = page.locator('.mode-card');
  assert.equal(await modes.count(), 3);
  const labels = await modes.allInnerTexts();
  assert.ok(labels.some((text) => /Open/.test(text)));
  assert.ok(labels.some((text) => /Approval/.test(text)));
  assert.ok(labels.some((text) => /Invite only/.test(text)));

  assert.ok(await page.locator('.allow-form input[type="email"]').isVisible());
});

test('changing the door to Approval sticks and is reported as current', async () => {
  const approval = page.locator('.mode-card', { hasText: 'Approval' });
  await approval.click();
  await page.getByText('Signups are now approval').waitFor();

  // The toast fires before the refreshed overview arrives; wait for the card
  // itself to become the active one instead of racing the network.
  await page.locator('.mode-card.is-active', { hasText: 'Approval' }).waitFor();
  assert.equal(
    (await page.locator('.admin-current strong').first().innerText()).trim().toLowerCase(),
    'approval'
  );

  await page.reload();
  await page.locator('.admin-totals').waitFor();
  assert.equal(
    (await page.locator('.admin-current strong').first().innerText()).trim().toLowerCase(),
    'approval'
  );

  // Put the door back so the rest of the suite sees the default.
  await page.locator('.mode-card', { hasText: 'Open' }).click();
  await page.locator('.mode-card.is-active', { hasText: 'Open' }).waitFor();
});

test('a superadmin gets a System owner link in the workspace shell', async () => {
  await page.goto('/dashboard');
  await page.locator('[data-testid="sidebar"]').waitFor();
  const link = page.locator('[data-testid="admin-link"]');
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), '/admin');
});
