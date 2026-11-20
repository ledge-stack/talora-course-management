'use strict';

const { PrismaClient } = require('@prisma/client');
const { assertSafeOpsTarget, parseOpsArgs, requireWriteConfirmation } = require('./ops-safety.cjs');

async function main() {
  const options = parseOpsArgs(process.argv.slice(2));
  const target = assertSafeOpsTarget(process.env, { disposableOnly: false });
  const expectedConfirm = `CONFIRM:${target.dbName}`;

  const now = new Date();
  const sessionCutoff = new Date(now.getTime() - options.sessionGraceDays * 24 * 60 * 60 * 1000);
  const notificationCutoff = new Date(now.getTime() - options.notificationDays * 24 * 60 * 60 * 1000);

  const prisma = new PrismaClient();
  try {
    const [
      expiredRateLimits,
      expiredPendingEmailChanges,
      expiredMobileSessions,
      expiredEmailVerifyUsers,
      expiredSchoolVerifyUsers,
      expiredResetTokenUsers,
      oldReadNotifications,
    ] = await Promise.all([
      prisma.rateLimitBucket.count({ where: { expiresAt: { lt: now } } }),
      prisma.pendingEmailChange.count({ where: { expiresAt: { lt: now } } }),
      prisma.mobileSession.count({
        where: {
          OR: [
            { expiresAt: { lt: sessionCutoff } },
            { revokedAt: { lt: sessionCutoff } },
          ],
        },
      }),
      prisma.user.count({
        where: {
          verificationToken: { not: null },
          verificationTokenExpires: { lt: now },
        },
      }),
      prisma.user.count({
        where: {
          schoolEmailVerificationToken: { not: null },
          schoolEmailVerificationExpires: { lt: now },
        },
      }),
      prisma.user.count({
        where: {
          resetToken: { not: null },
          resetTokenExpires: { lt: now },
        },
      }),
      prisma.notification.count({
        where: {
          isRead: true,
          createdAt: { lt: notificationCutoff },
        },
      }),
    ]);

    const { execute } = requireWriteConfirmation({
      apply: options.apply,
      confirm: options.confirm,
      expectedConfirm,
      targetSummary: target.redactedUrl,
      previewLines: [
        `Expired rate-limit buckets: ${expiredRateLimits}`,
        `Expired pending email changes: ${expiredPendingEmailChanges}`,
        `Expired/revoked mobile sessions (>${options.sessionGraceDays}d): ${expiredMobileSessions}`,
        `Users with expired primary verification tokens: ${expiredEmailVerifyUsers}`,
        `Users with expired school-webmail tokens: ${expiredSchoolVerifyUsers}`,
        `Users with expired password-reset tokens: ${expiredResetTokenUsers}`,
        `Read notifications older than ${options.notificationDays}d: ${oldReadNotifications}`,
      ],
    });

    if (!execute) return;

    const applied = await prisma.$transaction(async (tx) => {
      const deletedRateLimits = await tx.rateLimitBucket.deleteMany({
        where: { expiresAt: { lt: now } },
      });
      const deletedPendingEmail = await tx.pendingEmailChange.deleteMany({
        where: { expiresAt: { lt: now } },
      });
      const deletedMobileSessions = await tx.mobileSession.deleteMany({
        where: {
          OR: [
            { expiresAt: { lt: sessionCutoff } },
            { revokedAt: { lt: sessionCutoff } },
          ],
        },
      });
      const clearedEmailTokens = await tx.user.updateMany({
        where: {
          verificationToken: { not: null },
          verificationTokenExpires: { lt: now },
        },
        data: {
          verificationToken: null,
          verificationTokenExpires: null,
        },
      });
      const clearedSchoolTokens = await tx.user.updateMany({
        where: {
          schoolEmailVerificationToken: { not: null },
          schoolEmailVerificationExpires: { lt: now },
        },
        data: {
          schoolEmailVerificationToken: null,
          schoolEmailVerificationExpires: null,
        },
      });
      const clearedResetTokens = await tx.user.updateMany({
        where: {
          resetToken: { not: null },
          resetTokenExpires: { lt: now },
        },
        data: {
          resetToken: null,
          resetTokenExpires: null,
        },
      });
      const deletedNotifications = await tx.notification.deleteMany({
        where: {
          isRead: true,
          createdAt: { lt: notificationCutoff },
        },
      });

      const summary = {
        notificationDays: options.notificationDays,
        sessionGraceDays: options.sessionGraceDays,
        deletedRateLimits: deletedRateLimits.count,
        deletedPendingEmail: deletedPendingEmail.count,
        deletedMobileSessions: deletedMobileSessions.count,
        clearedEmailTokens: clearedEmailTokens.count,
        clearedSchoolTokens: clearedSchoolTokens.count,
        clearedResetTokens: clearedResetTokens.count,
        deletedNotifications: deletedNotifications.count,
      };

      await tx.auditLog.create({
        data: {
          action: 'RETENTION_CLEANUP_EXECUTED',
          details: JSON.stringify(summary),
        },
      });

      return summary;
    });

    console.log('Retention cleanup applied:', JSON.stringify(applied));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
