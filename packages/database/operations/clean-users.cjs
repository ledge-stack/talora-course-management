const { PrismaClient } = require('@prisma/client');
const { authorizeWrite, mayReadLocalPreview } = require('./safety.cjs');
const prisma = new PrismaClient();

async function cleanSystem() {
  try {
    const writeAuthorized = authorizeWrite('clean users');
    if (!writeAuthorized) {
      if (mayReadLocalPreview()) {
        const adminIds = (await prisma.user.findMany({
          where: { roles: { some: { role: 'PLATFORM_ADMIN' } } },
          select: { id: true },
        })).map(user => user.id);
        const [groups, enrollments, submissions, issues, users] = await Promise.all([
          prisma.group.count(), prisma.enrollment.count(), prisma.submission.count(),
          prisma.issue.count(), prisma.user.count({ where: { id: { notIn: adminIds } } }),
        ]);
        console.log('Rows a cleanup would affect:', { groups, enrollments, submissions, issues, users });
      } else {
        console.log('No row preview was read; configure a disposable localhost database to inspect affected counts.');
      }
      return;
    }

    const adminIds = (await prisma.user.findMany({
      where: { roles: { some: { role: 'PLATFORM_ADMIN' } } },
      select: { id: true },
    })).map(user => user.id);
    console.log('Starting confirmed disposable database cleanup.');

    // 1. Delete all groups (this cascades down to memberships and requests)
    const groupsDeleted = await prisma.group.deleteMany({});
    console.log(`Deleted ${groupsDeleted.count} groups (and their memberships/requests).`);

    // 2. Delete all enrollments
    const enrollmentsDeleted = await prisma.enrollment.deleteMany({});
    console.log(`Deleted ${enrollmentsDeleted.count} enrollments.`);

    // 3. Delete all submissions
    const submissionsDeleted = await prisma.submission.deleteMany({});
    console.log(`Deleted ${submissionsDeleted.count} submissions.`);

    // 4. Delete all student issues
    const issuesDeleted = await prisma.issue.deleteMany({});
    console.log(`Deleted ${issuesDeleted.count} issues.`);

    // 5. Delete users (except the two kept)
    const usersDeleted = await prisma.user.deleteMany({
      where: { id: { notIn: adminIds } },
    });
    console.log(`Successfully deleted ${usersDeleted.count} users (and their cascaded relations).`);

    console.log('System is fresh and ready for new use!');
  } catch (error) {
    console.error('Error during cleanup:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

cleanSystem();
