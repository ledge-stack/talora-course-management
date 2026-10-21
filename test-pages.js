const http = require('http');

async function testPages() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Page checks are disabled when NODE_ENV=production.');
  }
  const { getTarget, mayReadLocalPreview } = require('./packages/database/operations/safety.cjs');
  const databaseTarget = getTarget();
  console.log(`Page check database target: ${databaseTarget.host}/${databaseTarget.database} (${process.env.DATABASE_TARGET || 'unverified target'})`);
  if (!mayReadLocalPreview()) {
    throw new Error('Page checks require a disposable localhost database.');
  }
  const baseUrl = new URL(process.env.TEST_BASE_URL || 'http://localhost:3000');
  if (baseUrl.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(baseUrl.hostname)) {
    throw new Error('TEST_BASE_URL must use plain HTTP on localhost, 127.0.0.1, or ::1.');
  }

  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  const { signJwt } = require('@talora/auth');
  
  // Get an active user
  const user = await prisma.user.findFirst({
    include: { roles: true }
  });
  
  const token = await signJwt({ userId: user.id, roles: user.roles });
  
  const urls = [
    '/',
    '/roster',
    '/assignments',
    '/timetable',
    '/groups'
  ];
  
  for (const path of urls) {
    const res = await fetch(new URL(path, baseUrl), {
      headers: {
        'Cookie': 'talora_token=' + token
      }
    });
    
    const text = await res.text();
    if (text.includes('Application error') || res.status === 500) {
      console.log('Error found on ' + path);
      // Next.js will print the error to the dev server console running in the background.
    } else {
      console.log(path + ' - ' + res.status);
    }
  }
  
  await prisma.$disconnect();
}
testPages().catch(console.error);
