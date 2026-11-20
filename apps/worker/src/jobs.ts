import { logError, logInfo } from '@talora/observability';

export const WORKER_LIMITS = {
  maxNotificationBatch: 100,
  maxDeliveryAttempts: 5,
  stalePendingMs: 60_000,
  defaultIntervalMs: 5 * 60 * 1000,
  minIntervalMs: 10_000,
  maxIntervalMs: 60 * 60 * 1000,
  revokedSessionRetentionDays: 7,
} as const;

export interface PendingNotificationRow {
  id: string;
  deliveryAttempts: number;
}

export interface WorkerPrismaClient {
  rateLimitBucket: {
    deleteMany(args: { where: { expiresAt: { lt: Date } } }): Promise<{ count: number }>;
  };
  pendingEmailChange: {
    deleteMany(args: { where: { expiresAt: { lt: Date } } }): Promise<{ count: number }>;
  };
  mobileSession: {
    deleteMany(args: {
      where: {
        OR: Array<{ expiresAt: { lt: Date } } | { revokedAt: { lt: Date } }>;
      };
    }): Promise<{ count: number }>;
  };
  notification: {
    findMany(args: {
      where: {
        deliveryChannel: 'IN_APP';
        deliveryStatus: 'PENDING';
        createdAt: { lte: Date };
      };
      orderBy: { createdAt: 'asc' };
      take: number;
      select: { id: true; deliveryAttempts: true };
    }): Promise<PendingNotificationRow[]>;
    updateMany(args: {
      where: { id: string; deliveryStatus: 'PENDING' };
      data: {
        deliveryStatus: 'DELIVERED' | 'FAILED';
        deliveredAt?: Date;
        lastAttemptAt: Date;
        deliveryAttempts?: { increment: number };
        lastErrorCode: string | null;
      };
    }): Promise<{ count: number }>;
  };
}

export function validateDatabaseUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
  } catch {
    return false;
  }
}

export function parseWorkerIntervalMs(raw: string | undefined): number {
  if (!raw || !raw.trim()) return WORKER_LIMITS.defaultIntervalMs;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return WORKER_LIMITS.defaultIntervalMs;
  return Math.max(WORKER_LIMITS.minIntervalMs, Math.min(WORKER_LIMITS.maxIntervalMs, parsed));
}

export async function cleanupExpiredRateLimits(
  prisma: Pick<WorkerPrismaClient, 'rateLimitBucket'>,
  now: Date = new Date(),
): Promise<{ deletedCount: number }> {
  const result = await prisma.rateLimitBucket.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  return { deletedCount: result.count };
}

export async function cleanupExpiredAuthArtifacts(
  prisma: Pick<WorkerPrismaClient, 'pendingEmailChange' | 'mobileSession'>,
  now: Date = new Date(),
): Promise<{ deletedPendingEmailChanges: number; deletedMobileSessions: number }> {
  const revokedCutoff = new Date(
    now.getTime() - WORKER_LIMITS.revokedSessionRetentionDays * 24 * 60 * 60 * 1000,
  );

  const [pendingEmailResult, mobileSessionResult] = await Promise.all([
    prisma.pendingEmailChange.deleteMany({
      where: { expiresAt: { lt: now } },
    }),
    prisma.mobileSession.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: revokedCutoff } }],
      },
    }),
  ]);

  return {
    deletedPendingEmailChanges: pendingEmailResult.count,
    deletedMobileSessions: mobileSessionResult.count,
  };
}

export async function recoverPendingInAppNotifications(
  prisma: Pick<WorkerPrismaClient, 'notification'>,
  now: Date = new Date(),
  options: { batchSize?: number; stalePendingMs?: number; maxDeliveryAttempts?: number } = {},
): Promise<{ scanned: number; recovered: number; failed: number; skipped: number }> {
  const take = Math.max(1, Math.min(options.batchSize ?? WORKER_LIMITS.maxNotificationBatch, 200));
  const staleMs = Math.max(0, options.stalePendingMs ?? WORKER_LIMITS.stalePendingMs);
  const maxAttempts = Math.max(1, options.maxDeliveryAttempts ?? WORKER_LIMITS.maxDeliveryAttempts);
  const staleCutoff = new Date(now.getTime() - staleMs);

  const candidates = await prisma.notification.findMany({
    where: {
      deliveryChannel: 'IN_APP',
      deliveryStatus: 'PENDING',
      createdAt: { lte: staleCutoff },
    },
    orderBy: { createdAt: 'asc' },
    take,
    select: { id: true, deliveryAttempts: true },
  });

  let recovered = 0;
  let failed = 0;
  let skipped = 0;

  for (let i = 0; i < candidates.length; i++) {
    const row = candidates[i];
    if (row.deliveryAttempts >= maxAttempts) {
      const updated = await prisma.notification.updateMany({
        where: { id: row.id, deliveryStatus: 'PENDING' },
        data: {
          deliveryStatus: 'FAILED',
          lastAttemptAt: now,
          lastErrorCode: 'MAX_ATTEMPTS_EXCEEDED',
        },
      });
      if (updated.count === 1) failed += 1;
      else skipped += 1;
      continue;
    }

    const updated = await prisma.notification.updateMany({
      where: { id: row.id, deliveryStatus: 'PENDING' },
      data: {
        deliveryStatus: 'DELIVERED',
        deliveredAt: now,
        lastAttemptAt: now,
        deliveryAttempts: { increment: 1 },
        lastErrorCode: null,
      },
    });
    if (updated.count === 1) recovered += 1;
    else skipped += 1;
  }

  return {
    scanned: candidates.length,
    recovered,
    failed,
    skipped,
  };
}

export interface MaintenanceCycleResult {
  rateLimits: { deletedCount: number } | null;
  authArtifacts: { deletedPendingEmailChanges: number; deletedMobileSessions: number } | null;
  notifications: { scanned: number; recovered: number; failed: number; skipped: number } | null;
  errors: number;
}

export async function runMaintenanceCycle(
  prisma: WorkerPrismaClient,
  options: {
    now?: Date;
    notificationBatchSize?: number;
    stalePendingMs?: number;
    maxDeliveryAttempts?: number;
  } = {},
): Promise<MaintenanceCycleResult> {
  const now = options.now ?? new Date();
  let rateLimits: { deletedCount: number } | null = null;
  let authArtifacts: { deletedPendingEmailChanges: number; deletedMobileSessions: number } | null = null;
  let notifications: { scanned: number; recovered: number; failed: number; skipped: number } | null = null;
  let errors = 0;

  try {
    rateLimits = await cleanupExpiredRateLimits(prisma, now);
  } catch (error) {
    errors += 1;
    logError('Rate-limit cleanup failed', error, { module: 'Worker', action: 'CLEANUP_RATE_LIMITS' });
  }

  try {
    authArtifacts = await cleanupExpiredAuthArtifacts(prisma, now);
  } catch (error) {
    errors += 1;
    logError('Expired auth cleanup failed', error, { module: 'Worker', action: 'CLEANUP_AUTH_ARTIFACTS' });
  }

  try {
    notifications = await recoverPendingInAppNotifications(prisma, now, {
      batchSize: options.notificationBatchSize,
      stalePendingMs: options.stalePendingMs,
      maxDeliveryAttempts: options.maxDeliveryAttempts,
    });
  } catch (error) {
    errors += 1;
    logError('Pending notification recovery failed', error, { module: 'Worker', action: 'RECOVER_NOTIFICATIONS' });
  }

  const totalChanged =
    (rateLimits?.deletedCount ?? 0) +
    (authArtifacts?.deletedPendingEmailChanges ?? 0) +
    (authArtifacts?.deletedMobileSessions ?? 0) +
    (notifications?.recovered ?? 0) +
    (notifications?.failed ?? 0);

  if (totalChanged > 0) {
    logInfo('Worker maintenance cycle completed', {
      module: 'Worker',
      action: 'MAINTENANCE_CYCLE',
      deletedRateLimits: rateLimits?.deletedCount ?? 0,
      deletedPendingEmailChanges: authArtifacts?.deletedPendingEmailChanges ?? 0,
      deletedMobileSessions: authArtifacts?.deletedMobileSessions ?? 0,
      recoveredNotifications: notifications?.recovered ?? 0,
      failedNotifications: notifications?.failed ?? 0,
      skippedNotifications: notifications?.skipped ?? 0,
      errors,
    });
  }

  return {
    rateLimits,
    authArtifacts,
    notifications,
    errors,
  };
}

export function createMaintenanceScheduler(
  prisma: WorkerPrismaClient,
  options: {
    intervalMs?: number;
    runOnStart?: boolean;
    notificationBatchSize?: number;
    stalePendingMs?: number;
    maxDeliveryAttempts?: number;
  } = {},
) {
  const intervalMs = Math.max(
    WORKER_LIMITS.minIntervalMs,
    Math.min(WORKER_LIMITS.maxIntervalMs, options.intervalMs ?? WORKER_LIMITS.defaultIntervalMs),
  );
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight: Promise<MaintenanceCycleResult> | null = null;
  let stopped = false;

  const runOnce = (): Promise<MaintenanceCycleResult> => {
    if (inFlight) return inFlight;
    const run = runMaintenanceCycle(prisma, {
      notificationBatchSize: options.notificationBatchSize,
      stalePendingMs: options.stalePendingMs,
      maxDeliveryAttempts: options.maxDeliveryAttempts,
    }).finally(() => {
      if (inFlight === run) inFlight = null;
    });
    inFlight = run;
    return run;
  };

  const start = (): void => {
    if (stopped || timer) return;
    if (options.runOnStart !== false) {
      void runOnce();
    }
    timer = setInterval(() => {
      if (!stopped) void runOnce();
    }, intervalMs);
  };

  const stop = async (): Promise<void> => {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (inFlight) {
      try {
        await inFlight;
      } catch {
        // Error already logged inside runMaintenanceCycle
      }
    }
  };

  return {
    intervalMs,
    runOnce,
    start,
    stop,
    isRunning: () => inFlight !== null,
  };
}
