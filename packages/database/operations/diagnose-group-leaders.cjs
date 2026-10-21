const { PrismaClient } = require('@prisma/client');
const { getTarget, mayReadLocalPreview } = require('./safety.cjs');

async function main() {
  const { host, database } = getTarget();
  console.log(`Leader diagnostic target: ${host}/${database} (${process.env.DATABASE_TARGET || 'unverified target'})`);
  if (!mayReadLocalPreview()) {
    throw new Error('Inspection is limited to a disposable localhost database. No query was run.');
  }

  const prisma = new PrismaClient();
  try {
    const groups = await prisma.group.findMany({
      select: { leaderId: true, memberships: { select: { studentId: true } } },
    });
    const missingLeader = groups.filter(group =>
      group.memberships.length > 0 && !group.memberships.some(member => member.studentId === group.leaderId),
    ).length;
    const empty = groups.filter(group => group.memberships.length === 0).length;
    console.log('Aggregate leader diagnostics:', { groups: groups.length, missingLeader, empty });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
