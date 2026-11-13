// Disposable temporary tables exercise the exact backfill without changing real records.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();

async function main() {
  await db.$transaction(async tx => {
    await tx.$executeRawUnsafe('CREATE TEMP TABLE "Enrollment" (id TEXT PRIMARY KEY, status TEXT) ON COMMIT DROP');
    await tx.$executeRawUnsafe('CREATE TEMP TABLE "EnrollmentEvent" ("enrollmentId" TEXT, status TEXT, "createdAt" TIMESTAMP) ON COMMIT DROP');
    const [table] = await tx.$queryRawUnsafe(`SELECT relnamespace = pg_my_temp_schema() AS temporary FROM pg_class WHERE oid = '"Enrollment"'::regclass`);
    assert.equal(table.temporary, true);
    await tx.$executeRawUnsafe(`INSERT INTO "Enrollment" VALUES
      ('denied','DENIED'), ('removed','REMOVED'), ('withdrawn-negative','WITHDRAWN'),
      ('pending-negative','PENDING'), ('approved-later','WITHDRAWN'), ('active','ACTIVE'),
      ('ordinary-withdrawal','WITHDRAWN'), ('same-time','WITHDRAWN')`);
    await tx.$executeRawUnsafe(`INSERT INTO "EnrollmentEvent" VALUES
      ('withdrawn-negative','DENIED','2026-01-01'), ('pending-negative','REMOVED','2026-01-01'),
      ('approved-later','DENIED','2026-01-01'), ('approved-later','ACTIVE','2026-01-02'),
      ('active','DENIED','2026-01-01'), ('ordinary-withdrawal','ACTIVE','2026-01-01'),
      ('same-time','ACTIVE','2026-01-01'), ('same-time','REMOVED','2026-01-01')`);
    const sql = fs.readFileSync(path.join(__dirname, '../packages/database/prisma/migrations/20261111000000_reapplication_approval/migration.sql'), 'utf8');
    for (const statement of sql.split(/;\s*(?:\n|$)/).filter(value => value.trim())) await tx.$executeRawUnsafe(statement);
    const rows = await tx.$queryRawUnsafe('SELECT id, "requiresReapplicationApproval" AS review FROM "Enrollment"');
    assert.deepEqual(Object.fromEntries(rows.map(row => [row.id, row.review])), {
      denied: true, removed: true, 'withdrawn-negative': true, 'pending-negative': true,
      'approved-later': false, active: false, 'ordinary-withdrawal': false, 'same-time': true,
    });
  });
  console.log('Reapplication backfill passed on synthetic temporary tables.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
