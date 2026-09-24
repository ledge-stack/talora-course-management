// Query the same schema objects that the login route needs. Useful as a
// post-migration smoke check against each actual deployment database.
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();

db.$queryRawUnsafe('SELECT u."sessionVersion", b."key" FROM "User" u CROSS JOIN "RateLimitBucket" b LIMIT 0')
  .then(() => console.log('Login database schema is ready.'))
  .catch(error => {
    console.error('Login database schema is not ready:', error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
