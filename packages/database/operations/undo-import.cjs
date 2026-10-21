const { PrismaClient } = require('@prisma/client');
const { authorizeWrite, mayReadLocalPreview } = require('./safety.cjs');
const prisma = new PrismaClient();

async function main() {
  const offeringId = '7bcf49a8-d1ef-46e5-ae14-2a3ccb708efa';
  const cutoffDate = new Date('2026-08-27T19:00:00Z');
  const writeAuthorized = authorizeWrite('undo roster import');
  if (!writeAuthorized) {
    if (mayReadLocalPreview()) {
      const [groups, enrollments, orphanCandidates] = await Promise.all([
        prisma.group.count({ where: { offeringId, createdAt: { gte: cutoffDate } } }),
        prisma.enrollment.count({ where: { offeringId, createdAt: { gte: cutoffDate } } }),
        prisma.user.count({
          where: {
            createdAt: { gte: cutoffDate },
            enrollments: { none: {} },
            memberships: { none: {} },
          },
        }),
      ]);
      console.log('Rows a rollback would inspect or remove:', { groups, enrollments, orphanCandidates });
    } else {
      console.log('No row preview was read; configure a disposable localhost database to inspect affected counts.');
    }
    return;
  }

  // 1. Delete group memberships for groups created after the cutoff
  const recentGroups = await prisma.group.findMany({
    where: { offeringId, createdAt: { gte: cutoffDate } },
    select: { id: true }
  });

  if (recentGroups.length > 0) {
    const groupIds = recentGroups.map(g => g.id);
    const delMemberships = await prisma.groupMembership.deleteMany({
      where: { groupId: { in: groupIds } }
    });
    console.log(`Deleted ${delMemberships.count} group memberships.`);

    const delGroups = await prisma.group.deleteMany({
      where: { id: { in: groupIds } }
    });
    console.log(`Deleted ${delGroups.count} groups.`);
  } else {
    console.log('No recent groups found.');
  }

  // 2. Delete enrollments created after cutoff
  const delEnrollments = await prisma.enrollment.deleteMany({
    where: { offeringId, createdAt: { gte: cutoffDate } }
  });
  console.log(`Deleted ${delEnrollments.count} enrollments.`);

  // Accounts are deliberately retained: the legacy import has no durable source
  // marker that can distinguish imported users from accounts created by people.
  console.log('User accounts were retained because this import has no reliable ownership marker.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
