'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { assertSafeSeedTarget } = require('./seed-safety.cjs');

const safe = { NODE_ENV: 'test', TALORA_ALLOW_DESTRUCTIVE_SEED: 'yes', DATABASE_URL: 'postgresql://user:pass@localhost:5432/talora_seed_disposable?schema=public' };

test('accepts explicitly enabled disposable local test or development targets', () => {
  assert.doesNotThrow(() => assertSafeSeedTarget(safe));
  assert.doesNotThrow(() => assertSafeSeedTarget({ ...safe, NODE_ENV: 'development', DATABASE_URL: 'postgres://user:pass@127.0.0.1/talora_seed_disposable' }));
});

test('rejects missing opt-in and production or unknown environments', () => {
  for (const change of [{ TALORA_ALLOW_DESTRUCTIVE_SEED: undefined }, { NODE_ENV: undefined }, { NODE_ENV: 'production' }, { VERCEL_ENV: 'production' }]) {
    assert.throws(() => assertSafeSeedTarget({ ...safe, ...change }), /Refusing unsafe database script/);
  }
});

test('rejects remote, malformed, ambiguous and non-disposable targets without exposing the URL', () => {
  for (const DATABASE_URL of [undefined, 'invalid', 'postgresql://user:secret@db.example.com/talora_seed_disposable', 'postgresql://user:secret@localhost/production', 'postgresql://user:secret@localhost/talora_seed_disposable?host=db.example.com', 'postgresql://user:secret@localhost/talora_seed_disposable?schema=private', 'postgresql://user:secret@localhost/talora_seed_disposable#other']) {
    assert.throws(() => assertSafeSeedTarget({ ...safe, DATABASE_URL }), (error) => /Refusing unsafe database script/.test(error.message) && !error.message.includes('secret'));
  }
});

test('legacy mutation entry points reject production before connecting', () => {
  const databaseDir = path.join(__dirname, '..');
  for (const [file, ts] of [['clean-users.js', false], ['undo-import.js', false], ['verify-all.js', false], ['prisma/seed.ts', true], ['prisma/seed-timetable.ts', true], ['prisma/populate_timetable.ts', true]]) {
    const args = ts ? ['-r', 'ts-node/register/transpile-only', file] : [file];
    const result = spawnSync(process.execPath, args, {
      cwd: databaseDir,
      env: { ...process.env, NODE_ENV: 'production', DATABASE_URL: 'postgresql://user:secret@localhost/talora_seed_disposable', TALORA_ALLOW_DESTRUCTIVE_SEED: 'yes' },
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0, file);
    assert.match(result.stderr, /Refusing unsafe database script/, file);
    assert.doesNotMatch(result.stderr, /user:secret/, file);
  }
});
