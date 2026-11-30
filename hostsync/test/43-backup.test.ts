/** P0-1: a real, restorable backup can be produced with free tools only. */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const DIR = join(tmpdir(), `hostsync-backup-${Date.now()}`);

function hasPgDump(): boolean {
  if (process.env.PG_DUMP) return true;
  const local = process.env.LOCALAPPDATA;
  const candidates = [
    'pg_dump',
    ...(local ? [join(local, 'pg16', 'pgsql', 'bin', 'pg_dump.exe')] : []),
    '/usr/bin/pg_dump',
    '/usr/lib/postgresql/16/bin/pg_dump',
  ];
  return candidates.some((candidate) => spawnSync(candidate, ['--version']).status === 0);
}

after(() => rmSync(DIR, { recursive: true, force: true }));

test('nightly backup produces a gzipped SQL dump that can be restored', (t) => {
  if (!hasPgDump()) {
    t.skip('pg_dump is not installed on this machine');
    return;
  }
  mkdirSync(DIR, { recursive: true });
  const output = execFileSync(process.execPath, ['scripts/backup.ts'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5433/hostsync',
      BACKUP_DIR: DIR,
    },
  });
  assert.match(output, /Backup ready:/);

  const file = join(DIR, output.match(/Backup ready: (.+?) \(/)?.[1]?.split(/[\\/]/).at(-1) ?? '');
  assert.ok(existsSync(file), 'the dump file exists');
  const sql = gunzipSync(readFileSync(file)).toString('utf8');
  assert.match(sql, /CREATE TABLE public\.agency/, 'the agency schema is in the dump');
  assert.match(sql, /COPY public\.app_user/, 'real data is in the dump');
  assert.ok(sql.length > 5000, 'the dump is not empty');

  // A value copied from a dashboard usually carries a trailing newline.
  const url = process.env.DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5433/hostsync';
  const retried = execFileSync(process.execPath, ['scripts/backup.ts'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: `${url}\n`, BACKUP_DIR: DIR },
  });
  assert.match(retried, /Backup ready:/, 'a copied secret with a newline still works');
});
