#!/usr/bin/env node
/**
 * Make a verified account the system owner.
 *
 *   DATABASE_URL=... npm run promote:superadmin -- you@example.com
 *
 * The GitHub workflow runs the same script with the repository secret, so the
 * owner can promote themselves without anyone else handling the DB string.
 */
import { query, closePool } from '../src/db.ts';
import { normalizeEmail } from '../src/auth/tokens.ts';

const email = normalizeEmail(process.argv[2] ?? '');
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: npm run promote:superadmin -- you@example.com');
  process.exit(1);
}

const rows = await query<{ email: string; display_name: string | null; is_verified: boolean }>(
  `update app_user set is_superadmin = true
    where lower(email) = lower($1)
    returning email, display_name, is_verified`,
  [email]
);
const user = rows[0];
if (!user) {
  console.error('No account with that email. Sign up and verify it first.');
  await closePool();
  process.exit(1);
}
if (!user.is_verified) {
  console.warn('Warning: this account has not verified its email yet.');
}
console.log(`Superadmin: ${user.email}${user.display_name ? ` (${user.display_name})` : ''}`);
await closePool();
