'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const {
  assertSafeOpsTarget,
  describeRedactedTarget,
  parseOpsArgs,
  requireWriteConfirmation,
} = require('./ops-safety.cjs');

test('describeRedactedTarget strips credentials and query parameters', () => {
  const target = describeRedactedTarget(
    'postgresql://syntheticuser:syntheticpass@127.0.0.1:5432/talora_seed_disposable?sslmode=require',
  );
  assert.equal(target.dbName, 'talora_seed_disposable');
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(target.redactedUrl, 'postgresql://127.0.0.1:5432/talora_seed_disposable');
  assert.equal(target.redactedUrl.includes('syntheticpass'), false);
});

test('assertSafeOpsTarget blocks production and unapproved remote hosts without exposing credentials', () => {
  const localEnv = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://syntheticuser:syntheticpass@localhost:5432/talora_test',
  };
  assert.equal(assertSafeOpsTarget(localEnv).dbName, 'talora_test');

  for (const blocked of [
    { ...localEnv, NODE_ENV: 'production' },
    { ...localEnv, VERCEL_ENV: 'production' },
    { NODE_ENV: 'test', DATABASE_URL: 'postgresql://syntheticuser:syntheticpass@db.example.test:5432/talora_prod' },
    { NODE_ENV: 'test', DATABASE_URL: 'invalid-url' },
    { NODE_ENV: 'test', DATABASE_URL: 'postgresql://syntheticuser:syntheticpass@localhost:5432/' },
  ]) {
    assert.throws(() => assertSafeOpsTarget(blocked), (error) => {
      assert.equal(error.message.includes('syntheticpass'), false);
      return /Refusing operations script/.test(error.message);
    });
  }

  assert.equal(
    assertSafeOpsTarget({
      NODE_ENV: 'development',
      TALORA_ALLOW_NONLOCAL_OPS: 'yes',
      DATABASE_URL: 'postgresql://syntheticuser:syntheticpass@db.example.test:5432/talora_staging',
    }).dbName,
    'talora_staging',
  );
});

test('parseOpsArgs and requireWriteConfirmation default to dry-run and require exact confirmation for --apply', () => {
  const dryArgs = parseOpsArgs([]);
  assert.equal(dryArgs.apply, false);
  assert.deepEqual(
    requireWriteConfirmation({
      apply: dryArgs.apply,
      confirm: dryArgs.confirm,
      expectedConfirm: 'CONFIRM:talora_seed_disposable',
      targetSummary: 'postgresql://127.0.0.1:5432/talora_seed_disposable',
      previewLines: ['Expired rate-limit buckets: 0'],
    }),
    { execute: false },
  );

  assert.throws(
    () =>
      requireWriteConfirmation({
        apply: true,
        confirm: 'WRONG',
        expectedConfirm: 'CONFIRM:talora_seed_disposable',
        targetSummary: 'postgresql://127.0.0.1:5432/talora_seed_disposable',
        previewLines: ['Expired rate-limit buckets: 0'],
      }),
    /Refusing write operation without exact confirmation/,
  );

  assert.deepEqual(
    requireWriteConfirmation({
      apply: true,
      confirm: 'CONFIRM:talora_seed_disposable',
      expectedConfirm: 'CONFIRM:talora_seed_disposable',
      targetSummary: 'postgresql://127.0.0.1:5432/talora_seed_disposable',
      previewLines: ['Expired rate-limit buckets: 0'],
    }),
    { execute: true },
  );
});

test('ops scripts fail closed in production before connecting or exposing credentials', () => {
  const repoRoot = path.resolve(__dirname, '../..');
  for (const script of ['scripts/ops/retention-cleanup.cjs', 'scripts/ops/reset-disposable-db.cjs']) {
    const res = spawnSync(process.execPath, [script, '--apply', '--confirm=CONFIRM:talora_seed_disposable'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        TALORA_ALLOW_DESTRUCTIVE_SEED: 'yes',
        DATABASE_URL: 'postgresql://syntheticuser:syntheticpass@127.0.0.1:5432/talora_seed_disposable',
      },
      encoding: 'utf8',
    });
    assert.notEqual(res.status, 0, script);
    assert.match(res.stderr, /Refusing operations script/, script);
    assert.equal(res.stderr.includes('syntheticpass'), false, script);
  }
});
