// Read-only preflight for upgrading a database that existed before Prisma Migrate.
// Run with DATABASE_URL set. Never mark a migration as applied based on this
// script alone: first compare the existing schema with the migration SQL.
const { PrismaClient } = require('@prisma/client');

const db = new PrismaClient();
const initialMigration = '20260812000000_init';

async function count(sql) {
  const [row] = await db.$queryRawUnsafe(sql);
  return row.count;
}

async function hasColumn(table, column) {
  const [row] = await db.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = ${table} AND column_name = ${column}
    ) AS present
  `;
  return row.present;
}

async function unattributedRows(table, column) {
  // Both identifiers come from the static list below, never from user input.
  return count(await hasColumn(table, column)
    ? `SELECT COUNT(*)::integer AS count FROM "${table}" WHERE "${column}" IS NULL`
    : `SELECT COUNT(*)::integer AS count FROM "${table}"`);
}

async function main() {
  const [tables] = await db.$queryRaw`
    SELECT to_regclass('"Institution"') IS NOT NULL AS existing,
           to_regclass('"_prisma_migrations"') IS NOT NULL AS history
  `;
  if (!tables.existing) {
    console.log('Empty database: apply the tracked migrations before deploying the web app.');
    return;
  }

  const problems = [];
  if (!tables.history || !await count(
    `SELECT COUNT(*)::integer AS count FROM "_prisma_migrations" WHERE migration_name = '${initialMigration}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL`
  )) problems.push('BASELINE_MISSING: existing tables have no applied initial migration; verify the schema before using migrate resolve.');
  if (tables.history && await count(`
    SELECT COUNT(*)::integer AS count FROM "_prisma_migrations"
    WHERE finished_at IS NULL AND rolled_back_at IS NULL`
  )) problems.push('FAILED_MIGRATION: inspect and recover the failed migration before deploying again.');

  const missingEnrollments = await count(`
    SELECT COUNT(*)::integer AS count FROM "GroupMembership" m
    LEFT JOIN "Enrollment" e ON e."studentId" = m."studentId" AND e."offeringId" = m."offeringId"
    WHERE e.id IS NULL`);
  const wrongOffering = await count(`
    SELECT COUNT(*)::integer AS count FROM "GroupMembership" m
    LEFT JOIN "Group" g ON g.id = m."groupId" AND g."offeringId" = m."offeringId"
    WHERE g.id IS NULL`);
  const wrongInstitution = await count(`
    SELECT COUNT(*)::integer AS count FROM "GroupMembership" m
    JOIN "User" u ON u.id = m."studentId"
    JOIN "CourseOffering" o ON o.id = m."offeringId"
    JOIN "AcademicTerm" t ON t.id = o."termId"
    WHERE u."institutionId" <> t."institutionId"`);
  if (missingEnrollments) problems.push(`MISSING_ENROLLMENTS: ${missingEnrollments} group memberships lack an enrollment; reconcile without deleting memberships.`);
  if (wrongOffering) problems.push(`CROSS_OFFERING_GROUPS: ${wrongOffering} memberships point to a group in a different offering.`);
  if (wrongInstitution) problems.push(`CROSS_INSTITUTION_MEMBERSHIPS: ${wrongInstitution} memberships cross institution boundaries; review before enrolling.`);

  for (const [table, column] of [['Announcement', 'authorId'], ['Submission', 'groupId'], ['Issue', 'offeringId']]) {
    const rows = await unattributedRows(table, column);
    if (rows) problems.push(`MISSING_${table.toUpperCase()}_${column.toUpperCase()}: ${rows} rows need attribution before the migration can make the field required.`);
  }

  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
  } else {
    console.log('Existing database passed migration data preflight. Apply pending migrations before deploying.');
  }
}

main().catch(error => {
  console.error('Migration preflight could not inspect the database:', error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
