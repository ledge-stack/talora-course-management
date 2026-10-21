const { PrismaClient } = require('@prisma/client');
const { getTarget, mayReadLocalPreview } = require('./safety.cjs');

async function main() {
  const { host, database } = getTarget();
  console.log(`Group inspection target: ${host}/${database} (${process.env.DATABASE_TARGET || 'unverified target'})`);
  if (!mayReadLocalPreview()) {
    throw new Error('Inspection is limited to a disposable localhost database. No query was run.');
  }

  const prisma = new PrismaClient();
  try {
    const [groups, memberships, archived] = await Promise.all([
      prisma.group.count(),
      prisma.groupMembership.count(),
      prisma.group.count({ where: { status: 'ARCHIVED' } }),
    ]);
    console.log('Aggregate group counts:', { groups, memberships, archived });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
