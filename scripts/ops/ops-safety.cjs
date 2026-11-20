'use strict';

const path = require('node:path');
const { assertSafeSeedTarget } = require(
  path.resolve(__dirname, '../../packages/database/prisma/seed-safety.cjs'),
);

const SAFE_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);

function parsePositiveIntOption(name, rawValue, defaultValue) {
  if (rawValue === undefined) return defaultValue;
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid value for ${name}: expected a positive integer.`);
  }
  return parsed;
}

function parseOpsArgs(argv = process.argv.slice(2)) {
  let apply = false;
  let confirm;
  let notificationDaysRaw;
  let sessionGraceDaysRaw;

  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else if (arg.startsWith('--confirm=')) {
      confirm = arg.slice('--confirm='.length);
    } else if (arg.startsWith('--notification-days=')) {
      notificationDaysRaw = arg.slice('--notification-days='.length);
    } else if (arg.startsWith('--session-grace-days=')) {
      sessionGraceDaysRaw = arg.slice('--session-grace-days='.length);
    } else {
      throw new Error(`Unknown operations option: ${arg}`);
    }
  }

  return {
    apply,
    confirm,
    notificationDays: parsePositiveIntOption('--notification-days', notificationDaysRaw, 180),
    sessionGraceDays: parsePositiveIntOption('--session-grace-days', sessionGraceDaysRaw, 30),
  };
}

function describeRedactedTarget(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('Refusing operations script: DATABASE_URL is missing or malformed.');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Refusing operations script: DATABASE_URL must use postgres:// or postgresql://.');
  }
  if (url.hash || url.searchParams.has('host')) {
    throw new Error('Refusing operations script: ambiguous DATABASE_URL host override or fragment.');
  }

  const dbName = url.pathname.replace(/^\/+/, '');
  if (!dbName) {
    throw new Error('Refusing operations script: DATABASE_URL must specify a target database name.');
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const portSuffix = url.port ? `:${url.port}` : '';
  return {
    hostname: host,
    dbName,
    redactedUrl: `${url.protocol}//${url.hostname}${portSuffix}/${dbName}`,
  };
}

function assertSafeOpsTarget(env = process.env, options = {}) {
  const { disposableOnly = false } = options;

  if (env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production') {
    throw new Error('Refusing operations script: production environments are blocked by policy.');
  }

  if (disposableOnly) {
    assertSafeSeedTarget(env);
    return describeRedactedTarget(env.DATABASE_URL);
  }

  const target = describeRedactedTarget(env.DATABASE_URL);
  const isLocal = SAFE_LOCAL_HOSTS.has(target.hostname.toLowerCase());
  if (!isLocal && env.TALORA_ALLOW_NONLOCAL_OPS !== 'yes') {
    throw new Error(
      `Refusing operations script against non-local host (${target.hostname}): set TALORA_ALLOW_NONLOCAL_OPS=yes after backing up the target.`,
    );
  }

  return target;
}

function requireWriteConfirmation({ apply, confirm, expectedConfirm, targetSummary, previewLines }) {
  console.log(`Target: ${targetSummary}`);
  console.log(`Mode: ${apply ? 'APPLY' : 'DRY-RUN (no changes written)'}`);
  for (const line of previewLines) {
    console.log(`  ${line}`);
  }

  if (!apply) {
    console.log(`Dry-run complete. Re-run with --apply --confirm=${expectedConfirm} to apply.`);
    return { execute: false };
  }

  if (confirm !== expectedConfirm) {
    throw new Error(
      `Refusing write operation without exact confirmation: pass --confirm=${expectedConfirm}.`,
    );
  }

  return { execute: true };
}

module.exports = {
  parseOpsArgs,
  describeRedactedTarget,
  assertSafeOpsTarget,
  requireWriteConfirmation,
};
