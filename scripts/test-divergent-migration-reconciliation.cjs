// Verifies that the restored divergent migration matches the canonical SQL checksum
// recorded in _prisma_migrations and enforces PendingEmailChange schema constraints.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

const MIGRATION_NAME = '20261021000000_verified_email_change';
const EXPECTED_SHA256 = '12912d78059c6528dc00cc7bb37894292608b17b3679aee04e5f79b805702f76';
const ROLLBACK_SENTINEL = 'SYNTHETIC_CHECK_ROLLBACK';

const db = new PrismaClient();

async function main() {
  const migrationPath = path.join(
    __dirname,
    '../packages/database/prisma/migrations',
    MIGRATION_NAME,
    'migration.sql',
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  const computedChecksum = crypto.createHash('sha256').update(migrationSql).digest('hex');

  assert.equal(
    computedChecksum,
    EXPECTED_SHA256,
    `Migration ${MIGRATION_NAME} SHA-256 drifted from expected canonical hash.`,
  );

  const appliedRows = await db.$queryRawUnsafe(
    `SELECT migration_name, checksum, finished_at, rolled_back_at
     FROM "_prisma_migrations"
     WHERE migration_name = $1`,
    MIGRATION_NAME,
  );
  assert.equal(appliedRows.length, 1, `Expected 1 _prisma_migrations row for ${MIGRATION_NAME}.`);
  const applied = appliedRows[0];
  assert.equal(applied.checksum, computedChecksum, 'Applied migration checksum must match disk SQL SHA-256.');
  assert.ok(applied.finished_at, 'Applied migration finished_at must be non-null.');
  assert.equal(applied.rolled_back_at, null, 'Applied migration must not be rolled back.');

  const columns = await db.$queryRawUnsafe(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'PendingEmailChange'`,
  );
  const columnNames = new Set(columns.map(row => row.column_name));
  for (const requiredColumn of ['userId', 'email', 'verificationToken', 'expiresAt', 'createdAt']) {
    assert.ok(columnNames.has(requiredColumn), `Missing column PendingEmailChange.${requiredColumn}`);
  }

  const indexes = await db.$queryRawUnsafe(
    `SELECT indexname, indexdef
     FROM pg_indexes
     WHERE schemaname = 'public' AND tablename = 'PendingEmailChange'`,
  );
  assert.ok(
    indexes.some(row => row.indexname === 'PendingEmailChange_email_key'),
    'Missing unique index PendingEmailChange_email_key',
  );

  // Exercise PK, unique email, and cascading user FK using synthetic rows in a rolled-back transaction.
  const suffix = crypto.randomBytes(6).toString('hex');
  const instId = `inst-reconcile-${suffix}`;
  const user1Id = `user-reconcile-1-${suffix}`;
  const user2Id = `user-reconcile-2-${suffix}`;
  const syntheticEmail = `reconcile-${suffix}@synthetic.example.test`;

  try {
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe(
        `INSERT INTO "Institution" (id, name, code, "updatedAt") VALUES ($1, $2, $3, NOW())`,
        instId,
        'Synthetic Reconciliation University',
        `SYNTH_${suffix.toUpperCase()}`,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "User" (id, "institutionId", email, "passwordHash", "fullName", "updatedAt")
         VALUES ($1, $2, $3, 'hash', 'Synthetic User One', NOW()),
                ($4, $2, $5, 'hash', 'Synthetic User Two', NOW())`,
        user1Id,
        instId,
        `one-${suffix}@synthetic.example.test`,
        user2Id,
        `two-${suffix}@synthetic.example.test`,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO "PendingEmailChange" ("userId", email, "verificationToken", "expiresAt")
         VALUES ($1, $2, 'token-hash', NOW() + INTERVAL '15 minutes')`,
        user1Id,
        syntheticEmail,
      );

      let duplicateRejected = false;
      await tx.$executeRawUnsafe('SAVEPOINT dup_pending_email');
      try {
        await tx.$executeRawUnsafe(
          `INSERT INTO "PendingEmailChange" ("userId", email, "verificationToken", "expiresAt")
           VALUES ($1, $2, 'token-hash-2', NOW() + INTERVAL '15 minutes')`,
          user2Id,
          syntheticEmail,
        );
      } catch (err) {
        const message = String(err && err.message ? err.message : '');
        const code = String(err && err.meta && err.meta.code ? err.meta.code : '');
        if (code === '23505' || /unique|duplicate key/i.test(message)) {
          duplicateRejected = true;
        }
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_pending_email');
      }
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT dup_pending_email');
      assert.equal(duplicateRejected, true, 'Duplicate PendingEmailChange.email must be rejected.');

      await tx.$executeRawUnsafe(`DELETE FROM "User" WHERE id = $1`, user1Id);
      const cascaded = await tx.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS count FROM "PendingEmailChange" WHERE "userId" = $1`,
        user1Id,
      );
      assert.equal(cascaded[0].count, 0, 'Deleting a User must cascade-delete its PendingEmailChange row.');

      throw new Error(ROLLBACK_SENTINEL);
    });
  } catch (err) {
    if (!(err instanceof Error) || err.message !== ROLLBACK_SENTINEL) {
      throw err;
    }
  }

  console.log(`Divergent migration reconciliation verified (${MIGRATION_NAME}, sha256=${computedChecksum}).`);
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
