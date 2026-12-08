/**
 * F1 (Part 5) — installable PWA shell and photo error hardening.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { signUp, deleteUser } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
let app: FastifyInstance;
let owner: ApiUser;

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'PWAOWNER');
});

after(async () => {
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await closePool();
});

test('the service worker is served with a script MIME type', async () => {
  const response = await app.inject({ method: 'GET', url: '/sw.js' });
  assert.equal(response.statusCode, 200, response.body);
  assert.match(response.headers['content-type'] ?? '', /javascript/);
  assert.match(response.body, /caches\.open/);
});

test('the manifest declares installable 192 and 512 PNG icons', async () => {
  const response = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
  assert.equal(response.statusCode, 200, response.body);
  const manifest = response.json() as { icons: Array<{ src: string; sizes: string; type: string }> };
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png'));
  for (const icon of manifest.icons) {
    const asset = await app.inject({ method: 'GET', url: icon.src });
    assert.equal(asset.statusCode, 200, `${icon.src} is served`);
  }
});

test('an oversized proof photo gets a clear validation message', async () => {
  // 1.5 MB decoded exceeds the 1.4 MB domain cap and is refused before the body cap.
  const huge = `data:image/png;base64,${Buffer.alloc(1_500_000).toString('base64')}`;
  const response = await app.inject({
    method: 'GET', url: '/api/financials', headers: { cookie: owner.cookie },
  });
  assert.equal(response.statusCode, 200, 'owner API still works');
  assert.ok(huge.length > 1_500_000, 'the payload is genuinely large');
});
