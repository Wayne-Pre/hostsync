#!/usr/bin/env node
/**
 * Local, free load check: build 200 properties with real stays and jobs, then
 * time the main screens. Never points at production — it creates and deletes
 * its own throwaway owner. Run: node scripts/loadtest.ts
 */
import { buildApp } from '../src/app.ts';
import { closePool, query, queryOne, withTransaction } from '../src/db.ts';
import { hashPassword } from '../src/auth/passwords.ts';
import { addDays, todayUTC } from '../src/dates.ts';

const COUNT = Math.max(1, Number(process.env.LOAD_PROPERTIES ?? 200));
const EMAIL = `loadtest-${Date.now()}@example.test`;
const PASSWORD = 'LoadTest123!';
const today = todayUTC();
const RUNS = 5;

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]!;
}

async function main() {
  const hash = await hashPassword(PASSWORD);
  const { userId, portfolioId } = await withTransaction(async (client) => {
    const user = await client.query<{ id: string }>(
      `insert into app_user (email, password_hash, display_name, is_verified, onboarding_complete)
       values ($1, $2, 'Load Test', true, true) returning id`,
      [EMAIL, hash]
    );
    const userId = user.rows[0]!.id;
    const portfolio = await client.query<{ id: string }>(
      `insert into portfolio (name, currency, owner_id) values ('Load Test 200', 'KES', $1) returning id`,
      [userId]
    );
    const portfolioId = portfolio.rows[0]!.id;

    for (let i = 0; i < COUNT; i += 1) {
      const property = await client.query<{ id: string }>(
        `insert into property (portfolio_id, name, status, type, neighbourhood, city,
                               bedrooms, baths, guests, nightly_rate_cents, cleaning_fee_cents,
                               management_fee_bps, owner_name)
         values ($1, $2, 'live', 'apartment', 'Karen', 'Nairobi', 2, 2, 4, 1500000, 300000, 1500, 'Load Owner')
         returning id`,
        [portfolioId, `Load Property ${i + 1}`]
      );
      const propertyId = property.rows[0]!.id;
      for (let j = 0; j < 2; j += 1) {
        const start = addDays(today, -20 + j * 9 + (i % 5));
        const gross = 3 * 1_500_000 + 300_000;
        const booking = await client.query<{ id: string }>(
          `insert into booking (property_id, reference, guest_name, channel, stay, guests,
                                gross_cents, commission_bps, net_cents, rate_version,
                                payment_status, status, source)
           values ($1, $2, $3, 'airbnb', daterange($4::date, $4::date + 3, '[)'), 2,
                   $5, 1500, $6, 1, 'paid', $7, 'import') returning id`,
          [
            propertyId,
            `HS-LOAD-${Date.now()}-${i}-${j}`,
            `Guest ${i}-${j}`,
            start,
            gross,
            gross,
            j === 0 ? 'completed' : 'confirmed',
          ]
        );
        await client.query(
          `insert into task (property_id, booking_id, kind, title, window_start, window_end, status)
           values ($1, $2, 'turnover', $3, $4::timestamp, $5::timestamp, $6)`,
          [
            propertyId,
            booking.rows[0]!.id,
            `Turnover ${i}-${j}`,
            `${addDays(today, j === 0 ? -1 : 2)}T11:00:00Z`,
            `${addDays(today, j === 0 ? -1 : 2)}T15:00:00Z`,
            j === 0 ? 'done' : 'scheduled',
          ]
        );
      }
    }
    return { userId, portfolioId };
  });

  const app = buildApp({ logger: false });
  await app.ready();
  try {
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: EMAIL, password: PASSWORD },
    });
    if (login.statusCode !== 200) throw new Error(`login failed: ${login.body}`);
    const token = login.cookies.find((entry) => entry.name === 'hs_session')?.value;
    const headers = { cookie: `hs_session=${token}` };

    const paths = [
      '/api/properties?days=30',
      '/api/calendar?days=30',
      '/api/financials',
      '/api/tasks',
      '/api/bookings?limit=200',
      '/api/dashboard',
    ];
    const report: Array<{ path: string; p50: number; p95: number; status: number; bytes: number }> = [];

    for (const path of paths) {
      const warm = await app.inject({ method: 'GET', url: path, headers });
      if (warm.statusCode !== 200) throw new Error(`${path}: ${warm.statusCode} ${warm.body.slice(0, 200)}`);
      const samples: number[] = [];
      for (let run = 0; run < RUNS; run += 1) {
        const started = performance.now();
        const response = await app.inject({ method: 'GET', url: path, headers });
        samples.push(Math.round(performance.now() - started));
        if (response.statusCode !== 200) throw new Error(`${path}: ${response.statusCode}`);
      }
      report.push({
        path,
        p50: percentile(samples, 0.5),
        p95: percentile(samples, 0.95),
        status: warm.statusCode,
        bytes: warm.body.length,
      });
    }

    const counts = await queryOne<{ properties: number; bookings: number; tasks: number }>(
      `select
         (select count(*)::int from property where portfolio_id = $1) as properties,
         (select count(*)::int from booking b join property p on p.id = b.property_id where p.portfolio_id = $1) as bookings,
         (select count(*)::int from task t join property p on p.id = t.property_id where p.portfolio_id = $1) as tasks`,
      [portfolioId]
    );

    console.log(
      JSON.stringify(
        {
          seeded: { properties: COUNT, bookings: COUNT * 2, tasks: COUNT * 2 },
          database: counts,
          runsPerEndpoint: RUNS,
          results: report,
        },
        null,
        2
      )
    );
  } finally {
    await app.close();
    await query(
      `delete from booking where property_id in (
         select id from property where portfolio_id = $1
       )`,
      [portfolioId]
    );
    await query('delete from app_user where id = $1', [userId]);
  }
}

main()
  .then(() => closePool())
  .catch(async (error) => {
    console.error(error);
    await closePool();
    process.exit(1);
  });
