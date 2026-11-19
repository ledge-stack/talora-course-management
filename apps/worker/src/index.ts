import { logInfo, logError } from '@talora/observability';
import { db } from '@talora/database';

function validateDatabaseUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  } catch {
    return false;
  }
}

if (!validateDatabaseUrl(process.env.DATABASE_URL)) {
  logError(
    'Missing or invalid DATABASE_URL configuration; worker refusing to start.',
    new Error('INVALID_DATABASE_URL'),
    { module: 'Worker', action: 'CONFIG_VALIDATION' }
  );
  process.exit(1);
}

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

logInfo('Talora Background Worker starting...', { module: 'Worker', action: 'INIT' });

// Keep the shared authentication limiter bounded as expired windows accumulate.
// Legacy unhardened `import-jobs` processing was removed; roster imports execute
// synchronously through the hardened `/api/v1/roster-import/execute` endpoint (#25).
const cleanupTimer = setInterval(() => {
  db.rateLimitBucket
    .deleteMany({ where: { expiresAt: { lt: new Date() } } })
    .catch(error => logError('Rate-limit cleanup failed', error, { module: 'Worker', action: 'CLEANUP' }));
}, CLEANUP_INTERVAL_MS);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(cleanupTimer);
  logInfo(`Received ${signal}; shutting down maintenance worker.`, { module: 'Worker', action: 'SHUTDOWN' });
  try {
    await db.$disconnect();
  } catch (error) {
    logError('Database disconnect failed during shutdown', error, { module: 'Worker', action: 'SHUTDOWN' });
  }
  process.exit(0);
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

logInfo('Worker ready: maintenance scheduler active.', { module: 'Worker', action: 'READY' });
