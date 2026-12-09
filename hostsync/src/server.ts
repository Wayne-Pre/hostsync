import { spawnSync } from 'node:child_process';
import { buildApp } from './app.ts';
import { startCalendarSync } from './calendar-sync.ts';
import { promoteEmails } from './admin.ts';

/**
 * The dev/prod entry point.
 *
 * Until now the app only existed as `buildApp()`, which tests drive in-memory
 * through `inject()`. Nothing ever called `listen()`, so there was no URL to
 * open. This is that URL.
 *
 * Free hosts do not offer a pre-deploy command, so the deploy itself runs the
 * migrations when RUN_MIGRATIONS=true. Migrations are idempotent, and this is
 * the same script the self-check uses locally.
 */
if (process.env.RUN_MIGRATIONS === 'true') {
  const migrated = spawnSync(process.execPath, ['scripts/migrate.ts'], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  if (migrated.status !== 0) process.exit(migrated.status ?? 1);
}

// An owner can nominate superadmin emails through Render's environment; the
// same accounts are promoted on every boot, so the grant survives a redeploy.
const ownerEmails = (process.env.SUPERADMIN_EMAILS ?? '')
  .split(',')
  .map((entry) => entry.trim())
  .filter(Boolean);
if (ownerEmails.length) {
  try {
    const promoted = await promoteEmails(ownerEmails);
    console.log(`superadmin accounts: ${promoted.join(', ') || 'none verified yet'}`);
  } catch (error) {
    // A boot must never fail because an optional grant could not be applied;
    // the owner can retry from the console workflow once the schema is ready.
    console.error('superadmin promotion skipped:', (error as Error).message);
  }
}

const port = Number(process.env.PORT ?? 3000);
// Cloud hosts route traffic to the container's public interface; binding only
// to loopback makes the service look healthy locally but unreachable online.
const host = process.env.HOST ?? '0.0.0.0';

const app = buildApp({ logger: process.env.LOG_LEVEL !== 'silent' });
let stopCalendarSync: () => void = () => {};

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopCalendarSync();
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port, host });
app.log.info(`HostSync ready on http://${host}:${port}`);

// A free host wakes this process on traffic; the first sync pass therefore
// happens after every idle period, and the timer covers an awake session.
stopCalendarSync = startCalendarSync((message) => app.log.info(message));
