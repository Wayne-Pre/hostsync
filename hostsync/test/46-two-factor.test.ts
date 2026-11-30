/** P1-10: office accounts can require TOTP; workers stay password-only. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { totpCode } from '../src/auth/totp.ts';
import { createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'correct-horse-battery';
const WORKER_EMAIL = `worker-2fa-${Date.now()}@example.test`;
let app: FastifyInstance;
let owner: ApiUser;
let secret = '';
let recovery: string[] = [];

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'TWO FACTOR');
});

after(async () => {
  await deleteUser(WORKER_EMAIL).catch(() => {});
  await deleteUser(owner.email).catch(() => {});
  await app.close();
  await closePool();
});

function asUser(url: string, cookie: string, payload?: Record<string, unknown>, method = 'POST') {
  return app.inject({
    method: method as 'GET' | 'POST',
    url,
    headers: { cookie },
    ...(payload ? { payload } : {}),
  });
}

test('an office account enrols with a real authenticator code', async () => {
  const status = await asUser('/auth/2fa/status', owner.cookie, undefined, 'GET');
  assert.equal(status.statusCode, 200);
  assert.equal((status.json() as { enabled: boolean }).enabled, false);

  const setup = await asUser('/auth/2fa/setup', owner.cookie);
  assert.equal(setup.statusCode, 200, setup.body);
  secret = (setup.json() as { secret: string }).secret;
  assert.match(secret, /^[A-Z2-7]{32}$/, 'a base32 TOTP secret');

  const bad = await asUser('/auth/2fa/enable', owner.cookie, { code: '000000' });
  assert.equal(bad.statusCode, 422, bad.body);

  const enabled = await asUser('/auth/2fa/enable', owner.cookie, { code: totpCode(secret) });
  assert.equal(enabled.statusCode, 200, enabled.body);
  recovery = (enabled.json() as { codes: string[] }).codes;
  assert.equal(recovery.length, 8);

  const on = await asUser('/auth/2fa/status', owner.cookie, undefined, 'GET');
  assert.equal((on.json() as { enabled: boolean }).enabled, true);
});

test('password alone is not a session; a code or recovery code completes sign-in', async () => {
  const first = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: owner.email, password: PASSWORD },
  });
  assert.equal(first.statusCode, 200, first.body);
  const challenge = first.json() as { twoFactor?: boolean; challengeToken?: string };
  assert.equal(challenge.twoFactor, true);
  assert.ok(challenge.challengeToken);
  assert.equal(first.cookies.length, 0, 'no session before the second factor');

  const wrong = await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    payload: { challengeToken: challenge.challengeToken, code: '000000' },
  });
  assert.equal(wrong.statusCode, 401, wrong.body);

  const second = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: owner.email, password: PASSWORD },
  });
  const token2 = (second.json() as { challengeToken: string }).challengeToken;
  const good = await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    payload: { challengeToken: token2, code: totpCode(secret) },
  });
  assert.equal(good.statusCode, 200, good.body);
  const cookie = good.cookies.find((entry) => entry.name === 'hs_session');
  assert.ok(cookie, 'a real session was issued');

  const me = await asUser('/auth/me', `hs_session=${cookie!.value}`, undefined, 'GET');
  assert.equal(me.statusCode, 200, me.body);

  const third = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: owner.email, password: PASSWORD },
  });
  const token3 = (third.json() as { challengeToken: string }).challengeToken;
  const recovered = await app.inject({
    method: 'POST',
    url: '/auth/2fa/verify',
    payload: { challengeToken: token3, code: recovery[0] },
  });
  assert.equal(recovered.statusCode, 200, recovered.body, 'a recovery code works once');
});

test('field-worker logins cannot enable two-factor authentication', async () => {
  const property = await createProperty(app, owner, { name: '2FA House' });
  const member = await app.inject({
    method: 'POST',
    url: '/api/team',
    headers: { cookie: owner.cookie },
    payload: { name: 'Field Worker', role: 'cleaner', phone: '+254700000321' },
  });
  const memberId = (member.json() as { member: { id: string } }).member.id;
  const account = await app.inject({
    method: 'POST',
    url: `/api/team/${memberId}/worker-account`,
    headers: { cookie: owner.cookie },
    payload: { email: WORKER_EMAIL, password: PASSWORD },
  });
  assert.equal(account.statusCode, 201, account.body);
  void property;

  const login = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: WORKER_EMAIL, password: PASSWORD },
  });
  assert.equal(login.statusCode, 200, login.body);
  const token = login.cookies.find((entry) => entry.name === 'hs_session')?.value;
  const setup = await asUser('/auth/2fa/setup', `hs_session=${token}`);
  assert.equal(setup.statusCode, 403, 'cleaners are not office accounts');
});
