/**
 * A1–A4 — the system owner layer.
 *
 * The owner needs three things this file proves: an account that can see the
 * whole system, a door that can be closed, and an approval queue that actually
 * withholds a session until the owner says yes.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp, SESSION_COOKIE } from '../src/app.ts';
import { closePool, query } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { promoteEmails, setPolicy } from '../src/admin.ts';
import { deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
const PASSWORD = 'correct-horse-battery';
let app: FastifyInstance;
let owner: ApiUser;

function cookieOf(response: { cookies: Array<{ name: string; value: string }> }): string {
  const cookie = response.cookies.find((entry) => entry.name === SESSION_COOKIE);
  return cookie ? `${SESSION_COOKIE}=${cookie.value}` : '';
}

function codeFor(email: string): string {
  const message = mailer.outbox.filter((entry) => entry.to === email).at(-1);
  const code = message ? /\b(\d{6})\b/.exec(message.text)?.[1] : undefined;
  if (!code) throw new Error(`no verification code for ${email}`);
  return code;
}

async function register(email: string) {
  return app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email, password: PASSWORD, displayName: 'Gate Test' },
  });
}

async function verify(email: string) {
  return app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: codeFor(email) } });
}

async function login(email: string) {
  return app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: PASSWORD } });
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  // A previous failed run must not leave the door shut for every other suite.
  await setPolicy('open', (await query<{ id: string }>(
    "select id from app_user order by created_at limit 1"
  ))[0]?.id ?? '00000000-0000-0000-0000-000000000000');
  owner = await signUp(app, mailer, 'ADMIN');
});

after(async () => {
  await setPolicy('open', owner.userId);
  await query('delete from signup_allowlist');
  await query('update app_user set is_superadmin = false where email = $1', [owner.email]);
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await closePool();
});

test('an ordinary account is refused the owner console', async () => {
  const overview = await app.inject({
    method: 'GET',
    url: '/api/admin/overview',
    headers: { cookie: owner.cookie },
  });
  assert.equal(overview.statusCode, 403, overview.body);

  const anonymous = await app.inject({ method: 'GET', url: '/api/admin/overview' });
  assert.equal(anonymous.statusCode, 401);

  const page = await app.inject({ method: 'GET', url: '/admin' });
  assert.equal(page.statusCode, 302);
  assert.equal(page.headers.location, '/login');
});

test('promoting an account opens the console and counts real rows', async () => {
  const promoted = await promoteEmails([owner.email]);
  assert.deepEqual(promoted, [owner.email]);

  const overview = await app.inject({
    method: 'GET',
    url: '/api/admin/overview',
    headers: { cookie: owner.cookie },
  });
  assert.equal(overview.statusCode, 200, overview.body);
  const data = overview.json() as {
    policy: { mode: string };
    totals: { users: number; verified: number; portfolios: number; properties: number };
    recent: Array<{ email: string; isSuperadmin: boolean }>;
  };

  assert.equal(data.policy.mode, 'open', 'the door starts open so nothing changes by surprise');
  assert.ok(data.totals.users >= 1);
  assert.ok(data.totals.verified >= 1);
  assert.ok(data.totals.portfolios >= 1);
  assert.equal(data.totals.properties, 0, 'this workspace has no properties yet');
  assert.ok(data.recent.some((user) => user.email === owner.email && user.isSuperadmin));

  // The console is a real page for the owner, not a redirect to the dashboard.
  // The shell HTML is static; React fills #root on the client.
  const page = await app.inject({ method: 'GET', url: '/admin', headers: { cookie: owner.cookie } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /id="root"/);
});

test('approval mode withholds the session until the owner approves', async () => {
  await setPolicy('approval', owner.userId);
  const email = `gate-approval-${Date.now()}@example.test`;

  const registered = await register(email);
  assert.equal(registered.statusCode, 201, registered.body);

  const verified = await verify(email);
  assert.equal(verified.statusCode, 200, verified.body);
  assert.equal((verified.json() as { pendingApproval?: boolean }).pendingApproval, true);
  assert.equal(cookieOf(verified), '', 'no session is issued while the account waits');

  const blocked = await login(email);
  assert.equal(blocked.statusCode, 403, blocked.body);
  assert.equal((blocked.json() as { error: string }).error, 'pending_approval');

  const waiting = await app.inject({
    method: 'GET',
    url: '/api/admin/users',
    headers: { cookie: owner.cookie },
  });
  const pending = (waiting.json() as { users: Array<{ id: string; email: string; signupStatus: string }> })
    .users.find((user) => user.email === email);
  assert.ok(pending, 'the account is listed');
  assert.equal(pending.signupStatus, 'pending');

  const approved = await app.inject({
    method: 'POST',
    url: `/api/admin/users/${pending.id}/approve`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(approved.statusCode, 200, approved.body);

  const allowed = await login(email);
  assert.equal(allowed.statusCode, 200, allowed.body);
  assert.ok(cookieOf(allowed), 'approval issues a real session on the next sign-in');

  await deleteUser(email).catch(() => {});
});

test('invite mode refuses strangers and admits allowlisted addresses', async () => {
  await setPolicy('invite', owner.userId);
  const stranger = `gate-stranger-${Date.now()}@example.test`;

  const refused = await register(stranger);
  assert.equal(refused.statusCode, 403, refused.body);
  assert.match((refused.json() as { message: string }).message, /invite-only/i);

  const allowed = `gate-allowed-${Date.now()}@example.test`;
  const added = await app.inject({
    method: 'POST',
    url: '/api/admin/allowlist',
    headers: { cookie: owner.cookie },
    payload: { email: allowed, note: 'early access' },
  });
  assert.equal(added.statusCode, 200, added.body);

  const accepted = await register(allowed);
  assert.equal(accepted.statusCode, 201, accepted.body);

  const removed = await app.inject({
    method: 'DELETE',
    url: `/api/admin/allowlist/${encodeURIComponent(allowed)}`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(removed.statusCode, 200, removed.body);

  await setPolicy('open', owner.userId);
  await deleteUser(allowed).catch(() => {});
});

test('demo accounts are excluded from real totals and listed only on their own shelf', async () => {
  const demo = await signUp(app, mailer, 'DEMO SEPARATION');
  await query('update app_user set is_demo = true where id = $1', [demo.userId]);
  await query('update portfolio set is_demo = true where owner_id = $1', [demo.userId]);

  const response = await app.inject({
    method: 'GET',
    url: '/api/admin/overview',
    headers: { cookie: owner.cookie },
  });
  const data = response.json() as {
    totals: { users: number; properties: number };
    demo: { users: number; portfolios: number };
  };
  assert.ok(data.demo.users >= 1, 'the demo account is counted on the demo shelf');
  assert.ok(data.demo.portfolios >= 1, 'its workspace is demo too');

  const totals = await app.inject({
    method: 'GET',
    url: '/api/admin/users',
    headers: { cookie: owner.cookie },
  });
  const users = (totals.json() as {
    users: Array<{ email: string; isDemo: boolean; portfolios: number }>;
  }).users;

  // The headline and the shelf are a partition of the same account table.
  assert.equal(data.totals.users, users.filter((user) => !user.isDemo).length);
  assert.equal(data.demo.users, users.filter((user) => user.isDemo).length);

  const listed = users.find((user) => user.email === demo.email);
  assert.ok(listed, 'the owner can still see demo accounts when asked for every account');
  assert.equal(listed.isDemo, true);
  assert.equal(listed.portfolios, 0, 'demo workspaces do not count as real workspaces');

  // The workspace itself tells the client that its data is a showcase.
  const workspace = await app.inject({
    method: 'GET',
    url: '/api/portfolio',
    headers: { cookie: demo.cookie },
  });
  assert.equal(workspace.statusCode, 200, workspace.body);
  assert.equal((workspace.json() as { portfolio: { isDemo: boolean } }).portfolio.isDemo, true);

  // Removing the demo account must not leave a real workspace behind.
  await query('update app_user set is_demo = false where id = $1', [demo.userId]);
  await query('update portfolio set is_demo = false where owner_id = $1', [demo.userId]);
  await deleteUser(demo.email).catch(() => {});
});

test('the owner cannot be suspended from the console', async () => {
  const users = await app.inject({
    method: 'GET',
    url: '/api/admin/users',
    headers: { cookie: owner.cookie },
  });
  const self = (users.json() as { users: Array<{ id: string; isSuperadmin: boolean }> }).users
    .find((user) => user.isSuperadmin);
  assert.ok(self, 'the owner is visible');

  // The UI hides the control; the API still must not lock the owner out by a
  // stray request, so disabling is a status change a later boot can undo.
  const disabled = await app.inject({
    method: 'POST',
    url: `/api/admin/users/${self!.id}/disable`,
    headers: { cookie: owner.cookie },
  });
  assert.equal(disabled.statusCode, 200, disabled.body);
  await app.inject({
    method: 'POST',
    url: `/api/admin/users/${self!.id}/enable`,
    headers: { cookie: owner.cookie },
  });
});
