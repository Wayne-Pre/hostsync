/**
 * Part 2 — the agency screen in a browser: an owner creates the agency, issues
 * an agent account, and that agent signs in to their own empty workspace.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { closePool } from '../src/db.ts';
import { deleteUser } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';
import { newUser, startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

const AGENT_PASSWORD = 'Bench-Agent-4821';
const AGENT_EMAIL = `agent-ui-${Date.now()}@example.test`;
let ui: UiHarness;
let admin: ApiUser;
let page: Awaited<ReturnType<UiHarness['signedIn']>>;
const contexts: BrowserContext[] = [];

before(async () => {
  ui = await startUi();
  admin = await newUser(ui.app, 'Agency HQ');
});

after(async () => {
  for (const context of contexts) await context.close();
  await deleteUser(AGENT_EMAIL).catch(() => {});
  await deleteUser(admin.email).catch(() => {});
  await ui.close();
  await closePool();
});

test('an owner creates an agency and the link appears in the sidebar', async () => {
  page = await ui.signedIn(admin);
  await page.goto('/agency', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'One agency, one workspace per agent' }).waitFor();

  await page.getByTestId('agency-name').fill('SmartEdge Property Group');
  await page.getByTestId('create-agency-button').click();

  await page.getByRole('heading', { name: 'SmartEdge Property Group' }).waitFor();
  const totals = page.getByTestId('agency-totals');
  await totals.waitFor();
  assert.match(await totals.innerText(), /agents/i);
  assert.match(await totals.innerText(), /properties/i);
  await page.getByTestId('agency-link').waitFor();
});

test('the admin issues an agent account and reads the roll-up', async () => {
  await page.getByTestId('add-agent-button').click();
  await page.getByTestId('agent-name').fill('Brian Omondi');
  await page.getByTestId('agent-email').fill(AGENT_EMAIL);
  await page.getByTestId('agent-password').fill(AGENT_PASSWORD);
  await page.getByTestId('agent-workspace').fill('Brian properties');
  await page.getByTestId('create-agent').click();

  const credentials = page.getByTestId('credentials');
  await credentials.waitFor();
  assert.match(await credentials.innerText(), new RegExp(AGENT_EMAIL.replace(/\./g, '\\.')));
  assert.match(await credentials.innerText(), new RegExp(AGENT_PASSWORD));
  await credentials.getByRole('button', { name: 'Done' }).click();

  const row = page.getByTestId('agent-row').filter({ hasText: 'Brian Omondi' });
  await row.waitFor();
  assert.match(await row.innerText(), /Brian properties/);
  assert.match(await row.innerText(), /0 properties/i);
  assert.match((await page.getByTestId('agency-totals').textContent()) ?? '', /agents\s*1/i);
});

test('the agent signs in alone and cannot administer the agency', async () => {
  const context = await ui.context();
  contexts.push(context);
  const agentPage = await context.newPage();
  await agentPage.setViewportSize({ width: 390, height: 820 });
  await agentPage.goto('/login');
  await agentPage.locator('#login-email').fill(AGENT_EMAIL);
  await agentPage.locator('#login-password').fill(AGENT_PASSWORD);
  await agentPage.getByRole('button', { name: 'Sign in' }).click();

  await agentPage.waitForURL('**/dashboard');
  // The header identity is hidden below the phone breakpoint; read its text.
  assert.match((await agentPage.getByTestId('user-name').textContent()) ?? '', /Brian Omondi/);
  assert.match((await agentPage.getByTestId('portfolio-pill').textContent()) ?? '', /BRIAN PROPERTIES/i);
  assert.equal(await agentPage.getByTestId('agency-link').count(), 0, 'an agent has no admin link');

  const width = await agentPage.evaluate(() => {
    const g = globalThis as any;
    return { view: g.innerWidth as number, scroll: g.document.documentElement.scrollWidth as number };
  });
  assert.ok(width.scroll <= width.view + 1, 'the agent workspace fits a phone');
});
