#!/usr/bin/env node
/**
 * Free nightly backup: pg_dump → gzip → a file that CI keeps as an artifact.
 *
 * No paid storage, no persistent disk on the host. The workflow in
 * .github/workflows/backup.yml runs this on a schedule and uploads the gzipped
 * dump as a GitHub Actions artifact (30-day retention on the free tier).
 */
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function pgDumpBinary(): string {
  if (process.env.PG_DUMP) return process.env.PG_DUMP;
  const local = process.env.LOCALAPPDATA;
  const candidates = [
    'pg_dump',
    ...(local
      ? [
          join(local, 'pg16', 'pgsql', 'bin', 'pg_dump.exe'),
          join(local, 'pg17', 'pgsql', 'bin', 'pg_dump.exe'),
        ]
      : []),
    '/usr/bin/pg_dump',
    '/usr/lib/postgresql/16/bin/pg_dump',
  ];
  for (const candidate of candidates) {
    const check = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    if (check.status === 0) return candidate;
  }
  throw new Error('pg_dump not found — set PG_DUMP to its path');
}

// Copying a secret out of a dashboard often leaves a trailing newline, which
// libpq reads as part of the sslmode value. Trim before handing it to pg_dump.
const url = process.env.DATABASE_URL?.trim();
if (!url) throw new Error('DATABASE_URL is required for a backup');

const binary = pgDumpBinary();
const dumped = spawnSync(
  binary,
  ['--no-owner', '--no-privileges', '--format=plain', url],
  { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }
);
if (dumped.status !== 0) {
  throw new Error(`pg_dump failed: ${dumped.stderr?.trim() || dumped.error?.message || dumped.status}`);
}
if (!/CREATE TABLE/.test(dumped.stdout)) {
  throw new Error('the dump contains no tables — refusing to call it a backup');
}

const day = new Date().toISOString().slice(0, 10);
const directory = resolve(process.env.BACKUP_DIR ?? 'backups');
mkdirSync(directory, { recursive: true });
const file = join(directory, `hostsync-${day}.sql.gz`);
const compressed = gzipSync(Buffer.from(dumped.stdout), { level: 9 });
writeFileSync(file, compressed);
console.log(`Backup ready: ${file} (${compressed.length} bytes)`);
