import { logInfo, logError } from '@talora/observability';
import { db } from '@talora/database';
import {
  createMaintenanceScheduler,
  parseWorkerIntervalMs,
  validateDatabaseUrl,
} from './jobs';

if (!validateDatabaseUrl(process.env.DATABASE_URL)) {
  logError(
    'Missing or invalid DATABASE_URL configuration; worker refusing to start.',
    new Error('INVALID_DATABASE_URL'),
    { module: 'Worker', action: 'CONFIG_VALIDATION' },
  );
  process.exit(1);
}

const intervalMs = parseWorkerIntervalMs(process.env.WORKER_INTERVAL_MS);

logInfo('Talora Background Worker starting...', {
  module: 'Worker',
  action: 'INIT',
  intervalMs,
});

// Maintenance scheduler cleans expired rate-limit/auth records and recovers any stalled
// pending IN_APP notification records without polling external brokers.
// Synchronous roster exports and transactional roster imports run directly inside API handlers.
const scheduler = createMaintenanceScheduler(db, {
  intervalMs,
  runOnStart: true,
});
scheduler.start();

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logInfo(`Received ${signal}; shutting down maintenance worker.`, {
    module: 'Worker',
    action: 'SHUTDOWN',
  });
  try {
    await scheduler.stop();
  } catch (error) {
    logError('Scheduler drain failed during shutdown', error, { module: 'Worker', action: 'SHUTDOWN' });
  }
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
