/** P1-7: the actor on every money-changing action is recorded and visible. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { closePool, query } from '../src/db.ts';
import { createCaptureTransport } from '../src/mail.ts';
import { addDays, todayUTC } from '../src/dates.ts';
import { createBooking, createProperty, deleteUser, signUp } from './api-helpers.ts';
import type { ApiUser } from './api-helpers.ts';

const mailer = createCaptureTransport();
let app: FastifyInstance;
let owner: ApiUser;
let propertyId: string;

function request(method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>) {
  return app.inject({
    method,
    url,
    headers: { cookie: owner.cookie },
    ...(payload ? { payload } : {}),
  });
}

before(async () => {
  app = buildApp({ mailer });
  await app.ready();
  owner = await signUp(app, mailer, 'ATTRIBUTION');
  const property = await createProperty(app, owner, { name: 'Attribution House' });
  propertyId = property.id;
  const account = await app.inject({
    method: 'PUT',
    url: `/api/properties/${property.id}/account`,
    headers: { cookie: owner.cookie },
    payload: { label: 'KCB 9911', verified: true, balanceCents: 0 },
  });
  assert.equal(account.statusCode, 200, account.body);
});

after(async () => {
  await app.close();
  await deleteUser(owner.email).catch(() => {});
  await closePool();
});

test('confirming and cancelling a stay records who did it', async () => {
  const booking = await createBooking(app, owner, {
    propertyId,
    guestName: 'Actor guest',
    channel: 'direct',
    status: 'pending',
    checkIn: addDays(todayUTC(), 5),
    checkOut: addDays(todayUTC(), 7),
    guests: 2,
  });
  const confirmed = await request('POST', `/api/bookings/${booking.id}/confirm`);
  assert.equal(confirmed.statusCode, 200, confirmed.body);

  const row = await query<{ confirmed_by: string | null }>(
    'select confirmed_by from booking where id = $1',
    [booking.id]
  );
  assert.equal(row[0]?.confirmed_by, owner.userId, 'the confirmer is stored');

  const other = await createBooking(app, owner, {
    propertyId,
    guestName: 'Another guest',
    channel: 'direct',
    checkIn: addDays(todayUTC(), 9),
    checkOut: addDays(todayUTC(), 11),
    guests: 2,
  });
  const cancelled = await request('POST', `/api/bookings/${other.id}/cancel`);
  assert.equal(cancelled.statusCode, 200, cancelled.body);
  const cancelledRow = await query<{ cancelled_by: string | null }>(
    'select cancelled_by from booking where id = $1',
    [other.id]
  );
  assert.equal(cancelledRow[0]?.cancelled_by, owner.userId);
});

test('ledger rows record who posted them and the feed shows a name', async () => {
  const booking = await createBooking(app, owner, {
    propertyId,
    guestName: 'Paying guest',
    channel: 'direct',
    checkIn: addDays(todayUTC(), 13),
    checkOut: addDays(todayUTC(), 16),
    guests: 2,
  });
  const paid = await request('POST', `/api/bookings/${booking.id}/payment`, {
    paymentStatus: 'paid',
  });
  assert.equal(paid.statusCode, 200, paid.body);

  const credit = await query<{ created_by: string | null }>(
    `select created_by from transaction
      where booking_id = $1 and category = 'booking_revenue' and kind = 'credit'`,
    [booking.id]
  );
  assert.equal(credit[0]?.created_by, owner.userId, 'the payment actor is on the ledger row');

  const expense = await request('POST', '/api/transactions/expense', {
    propertyId,
    date: addDays(todayUTC(), -1),
    category: 'housekeeping',
    amountCents: 12_000,
    description: 'Attribution clean',
  });
  assert.equal(expense.statusCode, 201, expense.body);

  const debit = await query<{ created_by: string | null }>(
    `select created_by from transaction
      where property_id = $1 and description = 'Attribution clean'`,
    [propertyId]
  );
  assert.equal(debit[0]?.created_by, owner.userId, 'the expense actor is on the ledger row');

  const feed = await request('GET', '/api/transactions');
  assert.equal(feed.statusCode, 200, feed.body);
  const rows = (feed.json() as {
    transactions: Array<{ description: string; by: string | null }>;
  }).transactions;
  const mine = rows.find((entry) => entry.description === 'Attribution clean');
  assert.equal(mine?.by, 'Test Owner', 'the actor is readable in the API');
});
