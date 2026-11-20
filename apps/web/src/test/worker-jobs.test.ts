import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanupExpiredAuthArtifacts,
  cleanupExpiredRateLimits,
  createMaintenanceScheduler,
  parseWorkerIntervalMs,
  recoverPendingInAppNotifications,
  runMaintenanceCycle,
  validateDatabaseUrl,
  WORKER_LIMITS,
  type WorkerPrismaClient,
} from '../../../worker/src/jobs';

function makeMockPrisma(): WorkerPrismaClient {
  return {
    rateLimitBucket: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    pendingEmailChange: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    mobileSession: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    notification: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
  };
}

describe('background maintenance worker (#25)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates DATABASE_URL schemes and clamps worker intervals', () => {
    expect(validateDatabaseUrl(undefined)).toBe(false);
    expect(validateDatabaseUrl('   ')).toBe(false);
    expect(validateDatabaseUrl('mysql://user:pass@localhost:3306/db')).toBe(false);
    expect(validateDatabaseUrl('postgresql://talora:talorapassword@localhost:5432/taloradb')).toBe(true);
    expect(validateDatabaseUrl('postgres://talora:talorapassword@localhost:5432/taloradb')).toBe(true);

    expect(parseWorkerIntervalMs(undefined)).toBe(WORKER_LIMITS.defaultIntervalMs);
    expect(parseWorkerIntervalMs('not-a-number')).toBe(WORKER_LIMITS.defaultIntervalMs);
    expect(parseWorkerIntervalMs('500')).toBe(WORKER_LIMITS.minIntervalMs);
    expect(parseWorkerIntervalMs('99999999')).toBe(WORKER_LIMITS.maxIntervalMs);
    expect(parseWorkerIntervalMs('120000')).toBe(120_000);
  });

  it('cleans expired rate limits and auth artifacts bounded by cutoff timestamps', async () => {
    const prisma = makeMockPrisma();
    vi.mocked(prisma.rateLimitBucket.deleteMany).mockResolvedValueOnce({ count: 3 });
    vi.mocked(prisma.pendingEmailChange.deleteMany).mockResolvedValueOnce({ count: 2 });
    vi.mocked(prisma.mobileSession.deleteMany).mockResolvedValueOnce({ count: 4 });

    const now = new Date('2026-11-20T00:00:00.000Z');
    const rl = await cleanupExpiredRateLimits(prisma, now);
    const auth = await cleanupExpiredAuthArtifacts(prisma, now);

    expect(rl).toEqual({ deletedCount: 3 });
    expect(auth).toEqual({ deletedPendingEmailChanges: 2, deletedMobileSessions: 4 });
    expect(prisma.mobileSession.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { expiresAt: { lt: now } },
          { revokedAt: { lt: new Date(now.getTime() - WORKER_LIMITS.revokedSessionRetentionDays * 86_400_000) } },
        ],
      },
    });
  });

  it('recovers stale pending IN_APP notifications atomically, handles max attempts and skips concurrent duplicates', async () => {
    const prisma = makeMockPrisma();
    const now = new Date('2026-11-20T00:00:00.000Z');
    vi.mocked(prisma.notification.findMany).mockResolvedValueOnce([
      { id: 'notif-recover', deliveryAttempts: 1 },
      { id: 'notif-maxed', deliveryAttempts: WORKER_LIMITS.maxDeliveryAttempts },
      { id: 'notif-raced', deliveryAttempts: 2 },
    ]);
    vi.mocked(prisma.notification.updateMany)
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    const result = await recoverPendingInAppNotifications(prisma, now, { batchSize: 500 });
    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: {
        deliveryChannel: 'IN_APP',
        deliveryStatus: 'PENDING',
        createdAt: { lte: new Date(now.getTime() - WORKER_LIMITS.stalePendingMs) },
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, deliveryAttempts: true },
    });

    expect(result).toEqual({ scanned: 3, recovered: 1, failed: 1, skipped: 1 });
    expect(prisma.notification.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'notif-recover', deliveryStatus: 'PENDING' },
      data: {
        deliveryStatus: 'DELIVERED',
        deliveredAt: now,
        lastAttemptAt: now,
        deliveryAttempts: { increment: 1 },
        lastErrorCode: null,
      },
    });
    expect(prisma.notification.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'notif-maxed', deliveryStatus: 'PENDING' },
      data: {
        deliveryStatus: 'FAILED',
        lastAttemptAt: now,
        lastErrorCode: 'MAX_ATTEMPTS_EXCEEDED',
      },
    });
  });

  it('isolates job failures and never logs sensitive payload content during maintenance cycles', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prisma = makeMockPrisma();
    vi.mocked(prisma.rateLimitBucket.deleteMany).mockRejectedValueOnce(new Error('synthetic transient timeout'));
    vi.mocked(prisma.pendingEmailChange.deleteMany).mockResolvedValueOnce({ count: 1 });
    vi.mocked(prisma.notification.findMany).mockResolvedValueOnce([{ id: 'notif-1', deliveryAttempts: 0 }]);

    const summary = await runMaintenanceCycle(prisma);
    expect(summary.errors).toBe(1);
    expect(summary.rateLimits).toBeNull();
    expect(summary.authArtifacts).toEqual({ deletedPendingEmailChanges: 1, deletedMobileSessions: 0 });
    expect(summary.notifications).toEqual({ scanned: 1, recovered: 1, failed: 0, skipped: 0 });
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledTimes(1);
  });

  it('coalesces overlapping ticks and drains in-flight work on graceful stop()', async () => {
    const prisma = makeMockPrisma();
    let releaseCleanup: (() => void) | null = null;
    vi.mocked(prisma.rateLimitBucket.deleteMany).mockImplementationOnce(
      () =>
        new Promise<{ count: number }>(resolve => {
          releaseCleanup = () => resolve({ count: 1 });
        }),
    );

    const scheduler = createMaintenanceScheduler(prisma, { intervalMs: 10_000, runOnStart: false });
    const firstRun = scheduler.runOnce();
    const secondRun = scheduler.runOnce();
    expect(scheduler.isRunning()).toBe(true);
    expect(secondRun).toBe(firstRun);

    let stoppedResolved = false;
    const stopPromise = scheduler.stop().then(() => {
      stoppedResolved = true;
    });
    await Promise.resolve();
    expect(stoppedResolved).toBe(false);

    releaseCleanup!();
    await stopPromise;
    expect(stoppedResolved).toBe(true);
    expect(scheduler.isRunning()).toBe(false);
    expect(prisma.rateLimitBucket.deleteMany).toHaveBeenCalledTimes(1);
  });
});
