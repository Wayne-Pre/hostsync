#!/usr/bin/env node
/**
 * Rebuild the marketing demo account from scratch: npm run seed:demo
 *
 * Uses DATABASE_URL, so it works locally against the dev database and in the
 * Render Shell against production. Everything is inserted through Postgres;
 * no email is sent. Re-running deletes and recreates the demo portfolio.
 */
import { query, queryOne, withTransaction, closePool } from '../src/db.ts';
import { hashPassword } from '../src/auth/passwords.ts';
import { addDays, todayUTC } from '../src/dates.ts';
import { REQUIRED_PHOTO_CATEGORIES } from '../src/operations.ts';

const EMAIL = 'demo@hostsync.app';
const PASSWORD = 'Demo12345!';
export const WORKER_EMAIL = 'cleaner@hostsync.app';
export const WORKER_PASSWORD = 'Cleaner12345!';
const AGENCY_EMAIL = 'agency@hostsync.app';
const AGENCY_PASSWORD = 'Agency12345!';
const BRIAN_EMAIL = 'brian@hostsync.app';
const GRACE_EMAIL = 'grace@hostsync.app';
const AGENT_PASSWORD = 'Agent12345!';
const COMMISSION = { airbnb: 1500, booking_com: 1500, vrbo: 800, direct: 0, whatsapp: 0 };
const CHANNELS = ['airbnb', 'booking_com', 'vrbo', 'direct', 'whatsapp'];
const CATEGORY_LABELS = {
  housekeeping: 'HOUSEKEEPING',
  maintenance: 'MAINTENANCE',
  consumables: 'CONSUMABLES',
  utilities: 'UTILITIES',
};
const TURNOVER_ITEMS = [
  'Strip beds and collect linen',
  'Clean kitchen and bathrooms',
  'Check inventory and consumables',
  'Test locks and report damage',
  'Mark the property ready',
];

type Channel = keyof typeof COMMISSION;
type Category = keyof typeof CATEGORY_LABELS;
type PropertySpec = [string, string, string, string, number, number, number, number, number, number, string];

function money(cents: number): string {
  return (cents / 100).toLocaleString('en-KE', { maximumFractionDigits: 0 });
}

async function main() {
  const passwordHash = await hashPassword(PASSWORD);
  const workerHash = await hashPassword(WORKER_PASSWORD);
  const summary = await withTransaction(async (client) => {
    await client.query("set local hostsync.ledger_purge = 'on'");
    // booking.property_id has no cascade, so clear stays before each owner.
    async function purge(email: string) {
      const found = await client.query('select id from app_user where lower(email) = lower($1)', [email]);
      if (!found.rows[0]) return;
      const oldId = found.rows[0].id;
      await client.query(
        `delete from booking where property_id in (
           select id from property where portfolio_id in (
             select id from portfolio where owner_id = $1
           )
         )`,
        [oldId]
      );
      await client.query('delete from app_user where id = $1', [oldId]);
    }
    for (const email of [EMAIL, AGENCY_EMAIL, BRIAN_EMAIL, GRACE_EMAIL]) {
      await purge(email);
    }

    const userRow = await client.query(
      `insert into app_user (email, password_hash, display_name, is_verified, onboarding_complete)
       values ($1, $2, 'Demo Owner', true, true) returning id`,
      [EMAIL, passwordHash]
    );
    const userId = userRow.rows[0].id;

    // The demo owner is the system owner: the console at /admin is part of the
    // product, so the seeded account has to be able to open it.
    await client.query('update app_user set is_superadmin = true where id = $1', [userId]);

    const portfolioRow = await client.query(
      `insert into portfolio (name, currency, default_management_fee_bps, owner_id, timezone, business_name, business_phone)
       values ('HostSync Demo', 'KES', 1800, $1, 'Africa/Nairobi', 'HostSync Demo', '+254 700 000 000')
       returning id`,
      [userId]
    );
    const portfolioId = portfolioRow.rows[0].id;

    for (const channel of CHANNELS) {
      await client.query(
        `insert into channel_connection (portfolio_id, channel, connected, business_number, account_ref)
         values ($1, $2, true, $3, $4)
         on conflict (portfolio_id, channel) do update set connected = true`,
        [portfolioId, channel, channel === 'whatsapp' ? '+254 700 000 001' : null, `${channel}-demo`]
      );
    }

    const people = [
      ['Mercy Wanjiru', 'manager', '+254 701 000 001', 120_000, 98, true],
      ['Otieno Kefa', 'cleaner', '+254 701 000 002', 45_000, 95, true],
      ['Faith Muthoni', 'cleaner', '+254 701 000 003', 45_000, 91, true],
      ['Samuel Kiptoo', 'cleaner', '+254 701 000 004', 48_000, 93, true],
      ['Amina Yusuf', 'front_desk', '+254 701 000 005', 60_000, 97, false],
    ];
    for (const [name, role, phone, rate, reliability, active] of people) {
      await client.query(
        `insert into team_member (portfolio_id, name, role, phone, hourly_rate_cents, reliability_pct, active)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [portfolioId, name, role, phone, rate, reliability, active]
      );
    }

    // A real field-worker login, linked to the cleaner the demo jobs go to.
    const worker = await client.query(
      `insert into app_user (email, password_hash, display_name, is_verified,
                             onboarding_complete, account_role)
       values ($1, $2, 'Otieno Kefa', true, true, 'cleaner')
       on conflict (lower(email)) do update
         set password_hash = excluded.password_hash,
             display_name = excluded.display_name,
             is_verified = true, onboarding_complete = true, account_role = 'cleaner',
             disabled = false
       returning id`,
      [WORKER_EMAIL, workerHash]
    );
    await client.query(
      `update team_member set user_id = $1
        where portfolio_id = $2 and name = 'Otieno Kefa'`,
      [worker.rows[0].id, portfolioId]
    );

    const propertySpecs: PropertySpec[] = [
      ['Karen Cottage', 'cottage', 'Karen', 'Nairobi', 2, 2, 4, 1_500_000, 300_000, 1500, 'David Mwangi'],
      ['Kilimani Loft', 'apartment', 'Kilimani', 'Nairobi', 1, 1, 2, 1_200_000, 200_000, 1800, 'Grace Njoroge'],
      ['Nyali Beach House', 'house', 'Nyali', 'Mombasa', 4, 3, 8, 3_200_000, 600_000, 1500, 'Peter Ochieng'],
      ['Westlands Penthouse', 'penthouse', 'Westlands', 'Nairobi', 3, 2, 6, 2_400_000, 400_000, 2000, 'Lydia Kamau'],
      ['Riverside Studio', 'studio', 'Riverside', 'Nairobi', 1, 1, 2, 900_000, 150_000, 1500, 'David Mwangi'],
      ['Safari View Villa', 'villa', 'Lavington', 'Nairobi', 5, 4, 10, 4_500_000, 800_000, 2500, 'Grace Njoroge'],
    ];

    const today = todayUTC();
    let bookingCount = 0;
    let revenue = 0;
    let expenses = 0;
    const propertyIds = [];

    for (const [index, spec] of propertySpecs.entries()) {
      const [name, type, area, city, beds, baths, guests, rate, cleaning, feeBps, owner] = spec;
      const p = await client.query(
        `insert into property (
           portfolio_id, name, status, type, neighbourhood, city, address,
           bedrooms, baths, guests, nightly_rate_cents, cleaning_fee_cents,
           management_fee_bps, owner_name, owner_email, currency, timezone,
           checkin_time, checkout_time
         ) values (
           $1, $2, 'live', $3, $4, $5, $6,
           $7, $8, $9, $10, $11, $12, $13, $14, 'KES', 'Africa/Nairobi',
           '15:00', '11:00'
         ) returning id`,
        [portfolioId, name, type, area, city, `${area}, ${city}`, beds, baths, guests,
          rate, cleaning, feeBps, owner, `owner${index + 1}@example.test`]
      );
      const propertyId = p.rows[0].id;
      propertyIds.push(propertyId);

      await client.query(
        `insert into property_account (property_id, label, verified, opening_balance_cents, balance_cents)
         values ($1, $2, true, $3, $3)`,
        [propertyId, ['KCB 3310', 'Equity 7781', 'Co-op 5520', 'Stanbic 1199', 'KCB 8842', 'Equity 4401'][index],
          (index + 1) * 250_000]
      );

      // Six non-overlapping stays per property: four historical, two upcoming.
      const offsets = [-150, -120, -75, -35, 1, 18];
      const guestNames: Array<[string, Channel]> = [
        ['Sofia Alvarez', 'airbnb'], ['Brian Otieno', 'booking_com'], ['Nina Patel', 'vrbo'],
        ['Tomas Weber', 'direct'], ['Aisha Mohamed', 'airbnb'], ['James Kimani', 'booking_com'],
      ];
      for (const [j, offset] of offsets.entries()) {
        const start = addDays(today, offset + index);
        const nights = 3 + (j % 3);
        const [guest, channel] = guestNames[j]!;
        const gross = nights * rate + cleaning;
        const bps = COMMISSION[channel];
        const commission = Math.round((gross * bps) / 10_000);
        const net = gross - commission;
        const status = offset < 0 ? 'completed' : 'confirmed';
        const paid = offset < 0 || j === 4;
        // A paid historical stay is booked into the current month's ledger.
        // Fixed day offsets can land entirely in the previous month (or the
        // next one) as the calendar rolls over, which would leave the finance
        // screen showing zero revenue for a fully seeded demo.
        const monthStart = `${today.slice(0, 7)}-01`;
        const occurredOn = start < monthStart ? monthStart : start;
        const ref = `HS-${9000 + index * 10 + j}`;

        const b = await client.query(
          `insert into booking (
             property_id, reference, guest_name, guest_email, guest_phone, channel,
             stay, guests, gross_cents, commission_bps, net_cents, rate_version,
             payment_status, status, source
           ) values (
             $1, $2, $3, $4, $5, $6,
             daterange($7::date, $7::date + $8::int, '[)'), $9,
             $10, $11, $12, 1, $13, $14, $15
           ) returning id`,
          [propertyId, ref, guest, `guest${index}${j}@example.test`, '+254 700 000 000',
            channel, start, nights, 2 + (j % 3), gross, bps, net,
            paid ? 'paid' : 'unpaid', status, channel === 'direct' ? 'manual' : 'import']
        );
        bookingCount += 1;
        if (paid) {
          revenue += gross;
          await client.query(
            `insert into transaction (portfolio_id, property_id, booking_id, account_id, kind, category,
               amount_cents, description, posted, occurred_on)
             values ($1, $2, $3, $2, 'credit', 'booking_revenue', $4, $5, true, $6::date)`,
            [portfolioId, propertyId, b.rows[0].id, gross, `Stay ${ref} — ${guest}`, occurredOn]
          );
          await client.query(
            'update property_account set balance_cents = balance_cents + $2 where property_id = $1',
            [propertyId, gross]
          );
        }

        // Every stay implies turnover work. The first upcoming job is left
        // unassigned on purpose, so the board shows the "assign someone"
        // choices; older ones show what scheduled, on-site and done look like.
        const taskPlan: Array<{ status: string; assignee: string | null; done: number }> = [
          { status: 'done', assignee: 'Otieno Kefa', done: 5 },
          { status: 'in_progress', assignee: 'Mercy Wanjiru', done: 2 },
          { status: 'done', assignee: 'Faith Muthoni', done: 5 },
          { status: 'scheduled', assignee: 'Otieno Kefa', done: 0 },
          { status: 'scheduled', assignee: null, done: 0 },
          { status: 'scheduled', assignee: 'Amina Yusuf', done: 0 },
        ];
        const plan = taskPlan[j]!;
        const t = await client.query(
          `insert into task (property_id, booking_id, kind, title, window_start, window_end, status, assignee, expected_cost_cents, required_photo_categories)
           select $1, $2, 'turnover', $3,
                  ($4::date + p.checkout_time) at time zone p.timezone,
                  ($4::date + p.checkin_time) at time zone p.timezone,
                  $5, $6, 350000, $7::jsonb
             from property p where p.id = $1
           returning id`,
          [propertyId, b.rows[0].id, `Turnover — ${guest}`, start, plan.status, plan.assignee,
            JSON.stringify(REQUIRED_PHOTO_CATEGORIES)]
        );
        for (const [position, label] of TURNOVER_ITEMS.entries()) {
          await client.query(
            `insert into task_checklist_item (task_id, position, label, done, done_at)
             values ($1, $2, $3, $4, case when $4 then now() else null end)`,
            [t.rows[0].id, position + 1, label, position < plan.done]
          );
        }
      }

      // A few operating expenses so the ledger is two-sided.
      for (const [category, amount, daysAgo] of [
        ['housekeeping', 24_000, 8], ['maintenance', 48_000, 21], ['utilities', 31_500, 40],
        ['consumables', 12_800, 55],
      ] as Array<[Category, number, number]>) {
        const date = addDays(today, -daysAgo - index);
        await client.query(
          `insert into transaction (portfolio_id, property_id, account_id, kind, category,
             amount_cents, description, posted, occurred_on)
           values ($1, $2, $2, 'debit', $3, -($4::bigint), $5, true, $6::date)`,
          [portfolioId, propertyId, category, amount,
            `${CATEGORY_LABELS[category]} — ${name}`, date]
        );
        expenses += amount;
        await client.query(
          'update property_account set balance_cents = balance_cents - $2 where property_id = $1',
          [propertyId, amount]
        );
      }
    }

    // Review history: 5 stars for most, one honest 3-star with a reply.
    const ratings = [5, 5, 4, 5, 3, 5, 4, 5];
    for (const [i, rating] of ratings.entries()) {
      await client.query(
        `insert into review (property_id, rating, channel, guest_name, body, received_at, responded_at)
         values ($1, $2, $3, $4, $5, now() - ($6::text || ' days')::interval, $7)`,
        [propertyIds[i % propertyIds.length], rating, CHANNELS[i % CHANNELS.length],
          ['Amara Osei', 'Peter Njoroge', 'Lena Fischer', 'Sam Okoro', 'Grace Wambui'][i % 5],
          rating === 5 ? 'Spotless place, seamless check-in.' : 'Great stay; the water heater needed attention.',
          3 + i * 4,
          rating === 3 ? null : nowSql()]
      );
    }

    // Three guest threads with honest delivery states.
    const threads = [
      ['Amara Osei', 'airbnb', 'amara@example.test', 'Is early check-in possible?', 'email', 'sent'],
      ['Brian Otieno', 'whatsapp', null, 'We arrived safely, thank you.', 'whatsapp', 'recorded'],
      ['Nina Patel', 'booking_com', 'nina@example.test', 'Could you send the gate code again?', 'email', 'sent'],
    ];
    for (const [i, [guest, channel, email, body, replyChannel, delivery]] of threads.entries()) {
      const c = await client.query(
        `insert into conversation (portfolio_id, property_id, guest_name, guest_email, channel, subject,
           unread_count, last_message_at)
         values ($1, $2, $3, $4, $5, 'Your stay', $6, now() - ($7::text || ' hours')::interval)
         returning id`,
        [portfolioId, propertyIds[i], guest, email, channel, i === 2 ? 1 : 0, 2 + i * 6]
      );
      const conversationId = c.rows[0].id;
      await client.query(
        `insert into message (conversation_id, direction, author_name, body, channel, delivery, created_at)
         values ($1, 'inbound', $2, $3, $4, 'sent', now() - ($5::text || ' hours')::interval)`,
        [conversationId, guest, body, channel, 3 + i * 6]
      );
      await client.query(
        `insert into message (conversation_id, direction, author_name, body, channel, delivery, created_at)
         values ($1, 'outbound', 'Demo Owner', $2, $3, $4, now() - ($5::text || ' hours')::interval)`,
        [conversationId, 'Thanks — we have you sorted.', replyChannel, delivery, 1 + i * 6]
      );
    }

    // One backdated fee override with a real history, and statements that reconcile.
    await client.query(
      `insert into fee_override (property_id, effective_from, fee_bps)
       values ($1, (date_trunc('month', current_date) - interval '1 month')::date, 1500)
       on conflict do nothing`,
      [propertyIds[0]]
    );

    const [year, month] = today.split('-').map(Number);
    const periodStart = new Date(Date.UTC(year!, month! - 1, 1)).toISOString().slice(0, 10);
    const periodEnd = new Date(Date.UTC(year!, month!, 1)).toISOString().slice(0, 10);
    let statements = 0;
    for (const [i, propertyId] of propertyIds.slice(0, 3).entries()) {
      const totals = await client.query(
        `select
           coalesce(sum(case when category = 'booking_revenue' then amount_cents else 0 end), 0)::bigint as gross,
           coalesce(sum(case when category <> 'booking_revenue' then -amount_cents else 0 end), 0)::bigint as costs
           from transaction
          where property_id = $1 and occurred_on >= $2::date and occurred_on < $3::date`,
        [propertyId, periodStart, periodEnd]
      );
      const gross = Number(totals.rows[0].gross);
      const costs = Number(totals.rows[0].costs);
      const bps = 1500 + i * 100;
      const fee = Math.round((gross * bps) / 10_000);
      const net = gross - costs - fee;
      await client.query(
        `insert into statement (portfolio_id, property_id, owner_name, period_start, period_end,
           gross_cents, expenses_cents, fee_bps, fee_cents, net_cents, status)
         values ($1, $2, 'Demo Owner', $3::date, $4::date, $5, $6, $7, $8, $9, $10)
         on conflict (property_id, period_start, period_end) do nothing`,
        [portfolioId, propertyId, periodStart, periodEnd, gross, costs, bps, fee, net,
          i === 0 ? 'approved' : 'draft']
      );
      statements += 1;
    }

    // An agency sits above two agent workspaces. Each agent has their own
    // portfolio; the admin only reads a roll-up. The demo cleaner is linked to
    // Brian's roster too, so one login shows both agencies' work.
    const agencyHash = await hashPassword(AGENCY_PASSWORD);
    const agentHash = await hashPassword(AGENT_PASSWORD);
    const adminRow = await client.query(
      `insert into app_user (email, password_hash, display_name, is_verified, onboarding_complete)
       values ($1, $2, 'Agency Admin', true, true) returning id`,
      [AGENCY_EMAIL, agencyHash]
    );
    const adminId = adminRow.rows[0].id;
    const agencyRow = await client.query(
      `insert into agency (name, currency, admin_user_id)
       values ('SmartEdge Property Group', 'KES', $1) returning id`,
      [adminId]
    );
    const agencyId = agencyRow.rows[0].id;
    await client.query('update app_user set agency_id = $2 where id = $1', [adminId, agencyId]);
    await client.query(
      `insert into portfolio (name, currency, owner_id, timezone, business_name)
       values ('Agency HQ', 'KES', $1, 'Africa/Nairobi', 'SmartEdge Property Group')`,
      [adminId]
    );

    const monthStart = `${today.slice(0, 7)}-01`;
    let agencyBookings = 0;
    let brianPortfolioId: string | null = null;
  let graceUserId: string | null = null;
    const agents = [
      {
        name: 'Brian Omondi', email: BRIAN_EMAIL, workspace: 'Brian properties',
        homes: [
          ['Lavington Terrace', 'apartment', 'Lavington', 1_800_000, 300_000],
          ['Kilimani Serviced', 'apartment', 'Kilimani', 1_400_000, 250_000],
          ['Karen Garden', 'cottage', 'Karen', 2_100_000, 350_000],
        ],
      },
      {
        name: 'Grace Wanjiku', email: GRACE_EMAIL, workspace: 'Grace properties',
        homes: [
          ['Nyali Perfoma', 'house', 'Nyali', 3_000_000, 500_000],
          ['Riverside Loft', 'apartment', 'Riverside', 1_100_000, 200_000],
        ],
      },
    ] as const;

    for (const agent of agents) {
      const userRow = await client.query(
        `insert into app_user (email, password_hash, display_name, is_verified,
                               onboarding_complete, account_role, agency_id)
         values ($1, $2, $3, true, true, 'owner', $4) returning id`,
        [agent.email, agentHash, agent.name, agencyId]
      );
      const agentUserId = userRow.rows[0].id;
      const pf = await client.query(
        `insert into portfolio (name, currency, owner_id, timezone)
         values ($1, 'KES', $2, 'Africa/Nairobi') returning id`,
        [agent.workspace, agentUserId]
      );
      const agentPortfolioId = pf.rows[0].id;
      if (agent.email === BRIAN_EMAIL) brianPortfolioId = agentPortfolioId;
      if (agent.email === GRACE_EMAIL) graceUserId = agentUserId;

      await client.query(
        `insert into team_member (portfolio_id, name, role, hourly_rate_cents, active)
         values ($1, $2, 'cleaner', 45000, true)`,
        [agentPortfolioId, 'Otieno Kefa']
      );

      for (const [home, type, area, rate, cleaning] of agent.homes) {
        const p = await client.query(
          `insert into property (portfolio_id, name, status, type, neighbourhood, city, address,
                                 bedrooms, baths, guests, nightly_rate_cents, cleaning_fee_cents,
                                 management_fee_bps, owner_name, owner_email, currency, timezone,
                                 checkin_time, checkout_time)
           values ($1, $2, 'live', $3, $4, 'Nairobi', $5, 2, 2, 4, $6, $7, 1500,
                   'Agency Client', 'client@example.test', 'KES', 'Africa/Nairobi', '15:00', '11:00')
           returning id`,
          [agentPortfolioId, home, type, area, `${area}, Nairobi`, rate, cleaning]
        );
        const propertyId = p.rows[0].id;
        await client.query(
          `insert into property_account (property_id, label, verified, opening_balance_cents, balance_cents)
           values ($1, 'Agency account', true, 250000, 250000)`,
          [propertyId]
        );

        const gross = rate * 3 + cleaning;
        const start = addDays(today, -12);
        const b = await client.query(
          `insert into booking (property_id, reference, guest_name, channel, stay, guests,
                                gross_cents, commission_bps, net_cents, rate_version,
                                payment_status, status, source)
           values ($1, $2, $3, 'airbnb', daterange($4::date, $4::date + 3, '[)'), 2,
                   $5, 1500, $6, 1, 'paid', 'completed', 'import') returning id`,
          [propertyId, `HS-A${agencyBookings + 1000}`, `Guest ${home}`, start, gross, gross]
        );
        await client.query(
          `insert into transaction (portfolio_id, property_id, booking_id, account_id, kind,
                                    category, amount_cents, description, posted, occurred_on)
           values ($1, $2, $3, $2, 'credit', 'booking_revenue', $4, $5, true, $6::date)`,
          [agentPortfolioId, propertyId, b.rows[0].id, gross, `Stay — ${home}`, monthStart]
        );
        await client.query(
          `update property_account set balance_cents = balance_cents + $2 where property_id = $1`,
          [propertyId, gross]
        );
        const agencyTask = await client.query<{ id: string }>(
          `insert into task (property_id, booking_id, kind, title, window_start, window_end,
                             status, assignee, expected_cost_cents, required_photo_categories)
           select $1, $2, 'turnover', $3,
                  ($4::date + p.checkout_time) at time zone p.timezone,
                  ($4::date + p.checkin_time) at time zone p.timezone,
                  'scheduled', 'Otieno Kefa', 350000, $5::jsonb
             from property p where p.id = $1
           returning id`,
          [propertyId, b.rows[0].id, `Turnover — ${home}`, addDays(today, 2),
            JSON.stringify(REQUIRED_PHOTO_CATEGORIES)]
        );
        // Agency jobs need the same checklist as demo jobs or the cleaner
        // cannot finish them in the guided flow.
        for (const [position, label] of TURNOVER_ITEMS.entries()) {
          await client.query(
            `insert into task_checklist_item (task_id, position, label)
             values ($1, $2, $3) on conflict (task_id, position) do nothing`,
            [agencyTask.rows[0]!.id, position + 1, label]
          );
        }
        agencyBookings += 1;
      }
    }

    // The worker's single login is linked to the demo roster and both agents'
    // rosters. One login, three workspaces, with per-roster pause preserved.
    await client.query(
      `update team_member set user_id = $1
        where portfolio_id = $2 and name = 'Otieno Kefa'`,
      [worker.rows[0].id, brianPortfolioId]
    );
    await client.query(
      `update team_member set user_id = $1
        where portfolio_id in (select id from portfolio where owner_id = $2)
          and name = 'Otieno Kefa' and user_id is null`,
      [worker.rows[0].id, graceUserId]
    );
    await client.query(
      `insert into agency_event (agency_id, actor_id, action, detail)
       values ($1, $2, 'demo_seeded', $3::jsonb)`,
      [agencyId, adminId, JSON.stringify({ agents: agents.length, properties: agencyBookings })]
    );

    // Everything this seed creates is showcase data. The owner console counts
    // real accounts and real portfolios only, so this flag is what keeps a demo
    // stay out of a live revenue number.
    await client.query(
      `update app_user set is_demo = true
        where lower(email) in ('demo@hostsync.app','agency@hostsync.app',
                               'brian@hostsync.app','grace@hostsync.app','cleaner@hostsync.app')`
    );
    await client.query(
      `update portfolio p set is_demo = true
         from app_user u where u.id = p.owner_id and u.is_demo`
    );
    await client.query(
      `update agency a set is_demo = true
        where a.admin_user_id in (select id from app_user where is_demo)`
    );

    return { userId, portfolioId, properties: propertyIds.length, bookings: bookingCount,
      revenue, expenses, statements, agencyBookings };
  });

  console.log(`Demo account ready: ${EMAIL} / ${PASSWORD}`);
  console.log(`Field-worker login: ${WORKER_EMAIL} / ${WORKER_PASSWORD}`);
  console.log(`  ${summary.properties} properties, ${summary.bookings} stays, ` +
    `${summary.statements} statements, revenue ${money(summary.revenue)}, expenses ${money(summary.expenses)}`);
  console.log(`Agency admin: ${AGENCY_EMAIL} / ${AGENCY_PASSWORD}`);
  console.log(`Agents: ${BRIAN_EMAIL} / ${AGENT_PASSWORD}, ${GRACE_EMAIL} / ${AGENT_PASSWORD}`);
  console.log(`  agency: 5 agent properties, ${summary.agencyBookings} stays`);
}

function nowSql() {
  return new Date().toISOString();
}

main().then(() => closePool()).catch(async (error) => {
  console.error(error);
  await closePool();
  process.exit(1);
});
