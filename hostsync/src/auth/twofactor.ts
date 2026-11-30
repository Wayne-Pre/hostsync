/** 2FA lifecycle: setup, challenge and verification, scoped to office accounts. */
import { query, queryOne } from '../db.ts';
import { ForbiddenError, ValidationError } from '../errors.ts';
import { randomToken, sha256 } from './tokens.ts';
import {
  generateTotpSecret,
  hashRecoveryCode,
  otpAuthUri,
  recoveryCodes,
  verifyTotp,
} from './totp.ts';

export interface TwoFactorUser {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  is_verified: boolean;
  onboarding_complete: boolean;
  force_password_reset: boolean;
  disabled: boolean;
  account_role: 'owner' | 'cleaner';
}

const USER_COLUMNS = `id, email, password_hash, display_name, is_verified,
                     onboarding_complete, force_password_reset, disabled, account_role`;

export async function loadUser(userId: string): Promise<TwoFactorUser | null> {
  return queryOne<TwoFactorUser>(`select ${USER_COLUMNS} from app_user where id = $1`, [userId]);
}

export async function isTwoFactorEnabled(userId: string): Promise<boolean> {
  const row = await queryOne<{ totp_enabled: boolean }>(
    'select totp_enabled from app_user where id = $1',
    [userId]
  );
  return row?.totp_enabled ?? false;
}

async function assertOfficeAccount(userId: string): Promise<void> {
  const user = await loadUser(userId);
  if (!user) throw new ForbiddenError('no such account');
  if (user.account_role !== 'owner') {
    throw new ForbiddenError('field-worker logins do not use two-factor authentication');
  }
}

/** A pending secret is stored but not active until a valid code is supplied. */
export async function startTwoFactorSetup(userId: string): Promise<{ secret: string; uri: string }> {
  await assertOfficeAccount(userId);
  const secret = generateTotpSecret();
  await query('update app_user set totp_secret = $2, totp_enabled = false where id = $1', [
    userId,
    secret,
  ]);
  const user = await loadUser(userId);
  return { secret, uri: otpAuthUri(user!.email, secret) };
}

export async function enableTwoFactor(userId: string, code: string): Promise<{ codes: string[] }> {
  await assertOfficeAccount(userId);
  const row = await queryOne<{ totp_secret: string | null }>(
    'select totp_secret from app_user where id = $1',
    [userId]
  );
  if (!row?.totp_secret) throw new ValidationError('start the setup first', 'code');
  if (!verifyTotp(row.totp_secret, code)) {
    throw new ValidationError('that authenticator code is not correct', 'code');
  }
  const codes = recoveryCodes();
  await query(
    `update app_user
        set totp_enabled = true, recovery_hashes = $2::jsonb
      where id = $1`,
    [userId, JSON.stringify(codes.map(hashRecoveryCode))]
  );
  return { codes };
}

export async function disableTwoFactor(userId: string, code: string): Promise<void> {
  await assertOfficeAccount(userId);
  const row = await queryOne<{ totp_secret: string | null }>(
    'select totp_secret from app_user where id = $1',
    [userId]
  );
  if (!row?.totp_secret || !verifyTotp(row.totp_secret, code)) {
    throw new ValidationError('that authenticator code is not correct', 'code');
  }
  await query(
    `update app_user set totp_enabled = false, totp_secret = null, recovery_hashes = '[]'::jsonb
      where id = $1`,
    [userId]
  );
}

/** Called after a correct password; the caller must not issue a session yet. */
export async function createTwoFactorChallenge(userId: string): Promise<string> {
  const token = randomToken(32);
  await query(
    `insert into two_factor_challenge (user_id, token_hash) values ($1, $2)`,
    [userId, sha256(token)]
  );
  return token;
}

/**
 * One challenge, one usable factor. A 6-digit value is checked against the
 * authenticator with a ±1 step tolerance; anything else is a recovery code.
 */
export async function verifyTwoFactorChallenge(
  token: string,
  code: string
): Promise<TwoFactorUser | null> {
  const challenge = await queryOne<{ id: string; user_id: string; attempts: number }>(
    `select id, user_id, attempts from two_factor_challenge
      where token_hash = $1 and expires_at > now()`,
    [sha256(token)]
  );
  if (!challenge || challenge.attempts >= 5) {
    if (challenge) await query('delete from two_factor_challenge where id = $1', [challenge.id]);
    return null;
  }

  const user = await loadUser(challenge.user_id);
  const factor = await queryOne<{
    totp_secret: string | null;
    recovery_hashes: string[];
  }>(
    'select totp_secret, recovery_hashes from app_user where id = $1',
    [challenge.user_id]
  );
  const value = code.trim();
  const ok =
    !!factor?.totp_secret && /^\d{6}$/.test(value)
      ? verifyTotp(factor.totp_secret, value)
      : !!factor &&
        (factor.recovery_hashes ?? []).includes(hashRecoveryCode(value));

  if (!ok) {
    await query(
      'update two_factor_challenge set attempts = attempts + 1 where id = $1',
      [challenge.id]
    );
    return null;
  }

  await query('delete from two_factor_challenge where id = $1', [challenge.id]);
  return ok && user ? user : null;
}
