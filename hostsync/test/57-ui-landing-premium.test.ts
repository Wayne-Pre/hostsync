/**
 * L1–L3 — the premium landing surface: verifiable guarantees, measured proof,
 * named pillars and decorative motion that respects reduced-motion settings.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserContext } from 'playwright-core';
import { PILLARS, PROOF, SIGNALS } from '../web/content.ts';
import { closePool } from '../src/db.ts';
import { startUi } from './ui-helpers.ts';
import type { UiHarness } from './ui-helpers.ts';

let ui: UiHarness;
let context: BrowserContext;

before(async () => {
  ui = await startUi();
  context = await ui.context();
});

after(async () => {
  await context.close();
  await ui.close();
  await closePool();
});

test('the hero shows the system console with verifiable guarantees', async () => {
  const page = await context.newPage();
  await page.goto('/');
  const console_ = page.locator('.hero-console');
  await console_.waitFor();
  const text = await console_.innerText();
  assert.match(text, /OPERATIONS/);
  assert.match(text, /Overlap excluded in Postgres/);
  assert.match(text, /Append-only/);
  assert.match(text, /Frozen on approval/);
  assert.match(text, /404/);
  assert.match(text, /ARGON2ID/);
  assert.match(text, /NIGHTLY SQL DUMP/);
  await page.close();
});

test('the trust rail and proof band carry real, checked facts', async () => {
  const page = await context.newPage();
  await page.goto('/');
  const rail = await page.locator('.trust-rail').innerText();
  for (const signal of SIGNALS) {
    assert.ok(rail.includes(signal.toUpperCase()), `${signal} is shown`);
  }
  const cells = page.locator('.proof-cell');
  assert.equal(await cells.count(), PROOF.length);
  for (const fact of PROOF) {
    assert.match(await page.locator('.proof-cell').filter({ hasText: fact.value }).innerText(),
      new RegExp(fact.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  }
  await page.close();
});

test('the assurance section explains four checks a careful operator makes', async () => {
  const page = await context.newPage();
  await page.goto('/');
  const pillars = page.locator('.pillar');
  assert.equal(await pillars.count(), PILLARS.length);
  for (const pillar of PILLARS) {
    const card = page.locator(`[data-pillar="${pillar.id}"]`);
    assert.match(await card.innerText(), new RegExp(pillar.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(await card.innerText(), new RegExp(pillar.label, 'i'));
  }
  await page.close();
});

test('decorative motion is present but disabled under reduced motion', async () => {
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const rail = page.locator('.trust-rail');
  await rail.waitFor();
  const name = await rail.evaluate((node) => (globalThis as any).getComputedStyle(node).animationName);
  assert.equal(name, 'none', 'reduced motion turns the reveal off');
  const opacity = await rail.evaluate((node) => (globalThis as any).getComputedStyle(node).opacity);
  assert.equal(opacity, '1', 'content stays fully visible');
  await page.close();
});
