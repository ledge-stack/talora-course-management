'use strict';

const { PrismaClient } = require('@prisma/client');
const { assertSafeOpsTarget, parseOpsArgs, requireWriteConfirmation } = require('./ops-safety.cjs');

async function main() {
  const options = parseOpsArgs(process.argv.slice(2));
  const target = assertSafeOpsTarget(process.env, { disposableOnly: true });
  const expectedConfirm = `RESET:${target.dbName}`;

  const prisma = new PrismaClient();
  try {
    const [institutions, users, offerings, groups, enrollments, submissions, issues] = await Promise.all([
      prisma.institution.count(),
      prisma.user.count(),
      prisma.courseOffering.count(),
      prisma.group.count(),
      prisma.enrollment.count(),
      prisma.submission.count(),
      prisma.issue.count(),
    ]);

    const { execute } = requireWriteConfirmation({
      apply: options.apply,
      confirm: options.confirm,
      expectedConfirm,
      targetSummary: target.redactedUrl,
      previewLines: [
        `Institutions to delete: ${institutions}`,
        `Users to delete: ${users}`,
        `Course offerings to delete: ${offerings}`,
        `Groups to delete: ${groups}`,
        `Enrollments to delete: ${enrollments}`,
        `Submissions to delete: ${submissions}`,
        `Issues to delete: ${issues}`,
      ],
    });

    if (!execute) return;

    await prisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({});
      await tx.rateLimitBucket.deleteMany({});
      await tx.exportJob.deleteMany({});
      await tx.importJob.deleteMany({});
      await tx.passwordResetRequest.deleteMany({});
      await tx.pendingEmailChange.deleteMany({});
      await tx.mobileSession.deleteMany({});
      await tx.identifierClaim.deleteMany({});
      await tx.notification.deleteMany({});
      await tx.courseMaterial.deleteMany({});
      await tx.submission.deleteMany({});
      await tx.assignment.deleteMany({});
      await tx.announcement.deleteMany({});
      await tx.issue.deleteMany({});
      await tx.timetableEvent.deleteMany({});
      await tx.groupChangeRequest.deleteMany({});
      await tx.groupPlaceholder.deleteMany({});
      await tx.groupMembership.deleteMany({});
      await tx.group.deleteMany({});
      await tx.enrollmentEvent.deleteMany({});
      await tx.enrollment.deleteMany({});
      await tx.userRole.deleteMany({});
      await tx.curriculumSuggestion.deleteMany({});
      await tx.courseOffering.deleteMany({});
      await tx.academicYearGeneration.deleteMany({});
      await tx.curriculumPlanEntry.deleteMany({});
      await tx.curriculumPlanVersion.deleteMany({});
      await tx.curriculumPlan.deleteMany({});
      await tx.classCohort.deleteMany({});
      await tx.cohort.deleteMany({});
      await tx.academicProgram.deleteMany({});
      await tx.academicTerm.deleteMany({});
      await tx.academicYear.deleteMany({});
      await tx.courseUnit.deleteMany({});
      await tx.user.deleteMany({});
      await tx.institution.deleteMany({});
    });

    console.log('Disposable database reset complete.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
